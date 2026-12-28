import { reportProviderTelemetry, type BrowserTelemetryProvider, type BrowserTelemetryReason } from './providerTelemetryService';
import {
  VIDNEST_MOVIE_TV_PROVIDER_IDS,
  VIDNEST_PROVIDER_ROUTES,
} from '../../functions/_shared/vidnestProviderRoutes';
import { withStreamNonce } from '../../functions/_shared/vidnestCrypto';
// The policy's dependency-free runtime is shared with Pages as .mjs; this
// resolver intentionally consumes that same implementation in the browser.
import {
  decodeFlixHqWorkerSource,
  isFlixHqCdnMediaSource,
  isFlixHqDirectMediaSource,
  isFlixHqWorkerMediaHost,
  // @ts-ignore -- the existing runtime module is paired with the typed barrel.
} from '../../functions/_shared/mediaRelayPolicy.mjs';
import {
  clearPlaybackQuarantine,
  getPlaybackQuarantine,
  rememberPlaybackQuarantine,
} from './playbackQuarantine';
import { applyProviderRuntimeOrder, getProviderTimeoutMs } from './providerConfigService';
import {
  getDesktopRelayBaseUrl,
  getDesktopResolverBaseUrl,
  initializeDesktopPlayback,
  isTauriRuntime,
} from './desktopBridge';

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

export type AnimeAudioMode = 'dub' | 'sub';
export type AnimeAudioEvidence = AnimeAudioMode | 'unknown' | 'conflict';

export interface DirectPlaybackIdentity {
  catalogId?: string;
  tmdbId?: string;
  title: string;
  kind: 'movie' | 'tv' | 'anime';
  /**
   * Some curated anime movies are cataloged as movies for TMDB/search
   * purposes, but their verified first-party route is /anime/:id. Keep that
   * narrow compatibility explicit so an anime route cannot satisfy an
   * ordinary movie identity by accident.
   */
  allowAnimeRouteForMovie?: boolean;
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
const KNOWN_AD_MEDIA_REFERENCE = /(?:tiktokcdn\.com|pwcloud\.animanga\.fun|(?:^|[^a-z0-9])ad[-_]?site(?:$|[^a-z0-9])|(?:^|[^a-z0-9])1x[-_]?bet(?:$|[^a-z0-9]))/i;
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

const AUDIO_EVIDENCE_KEYS = [
  'subOrDub',
  'sub_or_dub',
  'audio',
  'language',
  'lang',
  'label',
  'name',
] as const;

/**
 * Provider audio fields are untrusted. Treat an explicit positive signal as
 * required for anime playback so an unknown-language stream can never be
 * presented as English dub merely because the requested route was /dub.
 */
function getAnimeAudioModes(value: unknown, key = ''): AnimeAudioMode[] {
  if (typeof value !== 'string') return [];
  const normalized = value.trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (!normalized) return [];

  const modes = new Set<AnimeAudioMode>();
  const normalizedKey = key.toLowerCase();
  if (normalizedKey === 'subordub' || normalizedKey === 'sub_or_dub' || normalizedKey === 'audio') {
    if (normalized === 'main') modes.add('dub');
    if (normalized === 'original') modes.add('sub');
  }
  if (/\b(?:english|eng|dub|dubbed|en)\b/i.test(normalized)) modes.add('dub');
  if (/\b(?:japanese|japan|jpn|sub|subs|subtitle|subtitles|original|ja)\b/i.test(normalized)) modes.add('sub');
  return [...modes];
}

export function classifyAnimeAudioEvidence(...records: unknown[]): AnimeAudioEvidence {
  const modes = new Set<AnimeAudioMode>();
  for (const record of records) {
    if (typeof record === 'string') {
      for (const mode of getAnimeAudioModes(record)) modes.add(mode);
      continue;
    }
    if (!record || typeof record !== 'object') continue;
    for (const key of AUDIO_EVIDENCE_KEYS) {
      const value = (record as Record<string, unknown>)[key];
      for (const mode of getAnimeAudioModes(value, key)) modes.add(mode);
    }
  }
  if (modes.size > 1) return 'conflict';
  return modes.values().next().value || 'unknown';
}

export function matchesRequestedAnimeAudio(
  requested: AnimeAudioMode,
  ...records: unknown[]
): boolean {
  return classifyAnimeAudioEvidence(...records) === requested;
}

function readHlsAttributeValue(line: string, key: string): string {
  const match = line.match(new RegExp('(?:^|,)' + key + '=("(?:[^"]|"")*"|[^,]*)', 'i'));
  if (!match) return '';
  return match[1].trim().replace(/^"|"$/g, '').replace(/""/g, '"');
}

/**
 * HLS masters can advertise multiple audio renditions even when the provider
 * JSON claims the requested mode. Inspect only structured NAME/LANGUAGE
 * attributes; the URI may contain unrelated header text such as
 * Accept-Language=en-US and must never create a false audio conflict.
 */
export function hlsAudioMatchesRequestedLanguage(
  manifest: string,
  language: DirectPlayback['language'],
): boolean {
  if (language !== 'English' && language !== 'Japanese') return true;
  const expected: AnimeAudioMode = language === 'English' ? 'dub' : 'sub';
  const renditions = manifest
    .split(/\r?\n/)
    .filter(line => /#EXT-X-MEDIA:TYPE=AUDIO\b/i.test(line))
    .map(line => ({
      mode: classifyAnimeAudioEvidence({
        name: readHlsAttributeValue(line, 'NAME'),
        language: readHlsAttributeValue(line, 'LANGUAGE'),
      }),
    }));
  if (renditions.length === 0) return true;

  const knownModes = new Set(
    renditions
      .map(rendition => rendition.mode)
      .filter((mode): mode is AnimeAudioMode => mode === 'dub' || mode === 'sub'),
  );
  // The native relay and hls.js player actively select the requested
  // rendition. A Japanese DEFAULT is acceptable on an English route when an
  // explicit English rendition is also present; only an opposite-only master
  // is rejected.
  return knownModes.size === 0 || knownModes.has(expected);
}

export function directPlaybackMatchesAnimeAudio(
  playback: Pick<DirectPlayback, 'language'>,
  requested: AnimeAudioMode | undefined,
): boolean {
  if (!requested) return true;
  return requested === 'dub'
    ? playback.language === 'English'
    : playback.language === 'Japanese';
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

const DEFAULT_DIRECT_RESOLVER_BASE = '/api/vidnest';
const DEFAULT_MEDIA_RELAY_BASE_URL = '/api/vidnest/stream';
const RELAY_BUILD_ENV = (import.meta as ImportMeta & {
  env?: { VITE_RELAY_BASE_URL?: string };
}).env;
// Keep the popup-free direct fallback on the live first-party resolver edge.
// This must move with the worker base or a resolver incident would still send
// the browser to the retired origin after native playback pauses.
const DIRECT_PROVIDER_BASE = 'https://promox.vidnest.fun';

function getDirectResolverBase(): string {
  return getDesktopResolverBaseUrl() || DEFAULT_DIRECT_RESOLVER_BASE;
}

function getDirectProviderBase(): string {
  // Desktop recovery must stay on the local Rust resolver first. The provider
  // origin rejects browser-origin requests with 403 even when the same route
  // succeeds through the native resolver, which supplies the narrow upstream
  // headers and preserves the relay/identity boundary. Browser builds may use
  // the configured same-origin resolver or the approved direct origin.
  return getDesktopResolverBaseUrl() || DIRECT_PROVIDER_BASE;
}
// Keep browser fallback paths coupled to the worker's approved route map.
// A duplicated string here previously made it easy for the UI and health
// probe to drift apart after a provider migration. Select the route by media
// kind so TV episodes cannot accidentally inherit a movie-only path.
function getDirectProviderRoute(provider: string, kind: 'movie' | 'tv'): string | undefined {
  const routes = (VIDNEST_PROVIDER_ROUTES as Record<string, { movie: string; tv: string }>)[provider];
  return routes?.[kind];
}

// VidNest's API response is a custom-base64 JSON envelope. Keeping the
// decoder here lets the app consume the media URL without loading the ad
// bearing VidNest page in an iframe.
const VIDNEST_ALPHABET = 'RB0fpH8ZEyVLkv7c2i6MAJ5u3IKFDxlS1NTsnGaqmXYdUrtzjwObCgQP94hoeW+/=';

const SUPPORTED_DIRECT_PROVIDERS = new Set<string>(VIDNEST_MOVIE_TV_PROVIDER_IDS);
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
const DIRECT_PROVIDER_MAX_ATTEMPTS = 2;
const DIRECT_PROVIDER_RETRY_DELAY_MS = 180;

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
  const pathAndHost = `${hostname}${source.pathname}${source.search}`;
  return hostname === 'pwcloud.animanga.fun'
    || hostname.endsWith('.tiktokcdn.com')
    || KNOWN_AD_MEDIA_REFERENCE.test(pathAndHost);
}

export function hasKnownAdMediaReference(value: string): boolean {
  return KNOWN_AD_MEDIA_REFERENCE.test(value);
}

const NON_RETRYABLE_PROVIDER_CODES = new Set([
  'provider_rate_limited',
  'provider_circuit_open',
  'provider_disabled',
  'provider_playback_paused',
]);
export type PlaybackFailureCategory =
  | 'timeout'
  | 'relay_allowlist_blocked'
  | 'episode_not_found'
  | 'upstream_http_error'
  | 'hls_manifest_error';

export const PLAYBACK_DIAGNOSTICS_EVENT = 'viewmaxxing:playback-diagnostics';

export interface PlaybackRouteAttemptDiagnostic {
  provider: string;
  route: string;
  kind: DirectPlaybackIdentity['kind'];
  season?: number;
  episode?: number;
  elapsedMs: number;
  outcome: 'success' | 'failed';
  failureCategory?: PlaybackFailureCategory;
  detail?: string;
}

export interface PlaybackDiagnostics {
  version: 1;
  startedAt: string;
  finishedAt?: string;
  result?: 'success' | 'failed';
  failureCategory?: PlaybackFailureCategory;
  route: string;
  kind: DirectPlaybackIdentity['kind'];
  title?: string;
  tmdbId?: string;
  season?: number;
  episode?: number;
  attempts: PlaybackRouteAttemptDiagnostic[];
}

type PlaybackDiagnosticsTarget = typeof globalThis & {
  __VIEWMAXXING_PLAYBACK_DIAGNOSTICS__?: PlaybackDiagnostics;
};

type ActivePlaybackRouteAttempt = {
  diagnostic: PlaybackRouteAttemptDiagnostic;
  startedAt: number;
};

let lastPlaybackDiagnostics: PlaybackDiagnostics | null = null;

function publishPlaybackDiagnostics(diagnostics: PlaybackDiagnostics): void {
  const snapshot = JSON.parse(JSON.stringify(diagnostics)) as PlaybackDiagnostics;
  lastPlaybackDiagnostics = snapshot;
  (globalThis as PlaybackDiagnosticsTarget).__VIEWMAXXING_PLAYBACK_DIAGNOSTICS__ = snapshot;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PLAYBACK_DIAGNOSTICS_EVENT, { detail: snapshot }));
  }
}

export function getLastPlaybackDiagnostics(): PlaybackDiagnostics | null {
  return lastPlaybackDiagnostics;
}

/** Local-only trace for direct sources that are not allowed through the Rust provider relay. */
export function recordExternalPlaybackAttempt(
  provider: string,
  route: string,
  kind: DirectPlaybackIdentity['kind'],
  outcome: 'success' | 'failed',
  detail?: string,
): void {
  const diagnostics = lastPlaybackDiagnostics || {
    version: 1 as const,
    startedAt: new Date().toISOString(),
    route,
    kind,
    attempts: [],
  };
  diagnostics.attempts.push({
    provider: provider.slice(0, 120),
    route: route.slice(0, 240),
    kind,
    elapsedMs: 0,
    outcome,
    ...(detail ? { detail: detail.slice(0, 240) } : {}),
  });
  diagnostics.result = outcome === 'success' ? 'success' : 'failed';
  diagnostics.finishedAt = new Date().toISOString();
  publishPlaybackDiagnostics(diagnostics);
}

/** Attach a post-resolution decoder failure to the local route trace. */
export function recordPlaybackRouteFailure(
  provider: string,
  failureCategory: PlaybackFailureCategory,
  detail?: string,
): void {
  if (!lastPlaybackDiagnostics) return;
  const attempt = [...lastPlaybackDiagnostics.attempts]
    .reverse()
    .find(candidate => candidate.provider === provider);
  if (!attempt) return;
  attempt.outcome = 'failed';
  attempt.failureCategory = failureCategory;
  if (detail) attempt.detail = detail.slice(0, 240);
  lastPlaybackDiagnostics.result = 'failed';
  lastPlaybackDiagnostics.failureCategory = failureCategory;
  lastPlaybackDiagnostics.finishedAt = new Date().toISOString();
  publishPlaybackDiagnostics(lastPlaybackDiagnostics);
  globalThis.console?.debug?.('[ViewMaxxing][playback-attempt]', {
    provider: attempt.provider,
    route: attempt.route,
    elapsedMs: attempt.elapsedMs,
    outcome: 'failed',
    failureCategory,
    ...(detail ? { detail: detail.slice(0, 240) } : {}),
  });
}

function createPlaybackDiagnostics(
  embedUrl: string,
  route: ParsedVidNestRoute,
  identity?: DirectPlaybackIdentity,
): PlaybackDiagnostics {
  const diagnostics: PlaybackDiagnostics = {
    version: 1,
    startedAt: new Date().toISOString(),
    route: `${route.kind}/${route.id}${route.season ? `/${route.season}/${route.episode}` : ''}`,
    kind: identity?.kind || route.kind,
    ...(identity?.title ? { title: identity.title } : {}),
    ...(identity?.tmdbId ? { tmdbId: identity.tmdbId } : {}),
    ...(identity?.season !== undefined ? { season: identity.season } : {}),
    ...(identity?.episode !== undefined ? { episode: identity.episode } : {}),
    attempts: [],
  };
  void embedUrl;
  publishPlaybackDiagnostics(diagnostics);
  return diagnostics;
}

function beginPlaybackRouteAttempt(
  diagnostics: PlaybackDiagnostics,
  provider: string,
  route: ParsedVidNestRoute | AnimePlaybackRoute,
): ActivePlaybackRouteAttempt {
  const routeSuffix = route.kind === 'tv'
    ? `/${route.season}/${route.episode}`
    : route.kind === 'anime'
      ? `/${route.episode || ''}/${route.audio || ''}`
      : '';
  const diagnostic: PlaybackRouteAttemptDiagnostic = {
    provider,
    route: `${provider}/${route.kind}/${route.id}${routeSuffix}`,
    kind: route.kind,
    ...(route.kind === 'tv' ? { season: Number(route.season), episode: Number(route.episode) } : {}),
    elapsedMs: 0,
    outcome: 'failed',
  };
  diagnostics.attempts.push(diagnostic);
  return { diagnostic, startedAt: Date.now() };
}

function finishPlaybackRouteAttempt(
  diagnostics: PlaybackDiagnostics,
  active: ActivePlaybackRouteAttempt,
  outcome: 'success' | 'failed',
  failureCategory?: PlaybackFailureCategory,
  detail?: string,
): void {
  active.diagnostic.elapsedMs = Math.max(0, Date.now() - active.startedAt);
  active.diagnostic.outcome = outcome;
  if (failureCategory) active.diagnostic.failureCategory = failureCategory;
  if (detail) active.diagnostic.detail = detail.slice(0, 240);
  publishPlaybackDiagnostics(diagnostics);
  globalThis.console?.debug?.('[ViewMaxxing][playback-attempt]', {
    provider: active.diagnostic.provider,
    route: active.diagnostic.route,
    elapsedMs: active.diagnostic.elapsedMs,
    outcome,
    ...(failureCategory ? { failureCategory } : {}),
    ...(detail ? { detail: detail.slice(0, 240) } : {}),
  });
}

function finishPlaybackDiagnostics(
  diagnostics: PlaybackDiagnostics,
  result: 'success' | 'failed',
  failureCategory?: PlaybackFailureCategory,
): void {
  diagnostics.result = result;
  diagnostics.finishedAt = new Date().toISOString();
  if (failureCategory) diagnostics.failureCategory = failureCategory;
  publishPlaybackDiagnostics(diagnostics);
}

const HEALTHY_DIRECT_ROUTE_TIMEOUT_MS = 14_000;
// Rust owns one bounded upstream retry at 6.5s. Let the frontend request live
// long enough to receive that result, while the 14s provider-route deadline
// still prevents a healthy lane from starving the rest of resolution.
const HEALTHY_DIRECT_REQUEST_TIMEOUT_MS = 13_500;
// A single slow provider must not consume the complete multi-provider
// resolution window. The per-provider deadline below is intentionally kept in
// the 5-6 second range so a desktop Catflix timeout still leaves time for the
// independent FlixHQ route.
const PROVIDER_REQUEST_TIMEOUT_MS = 5500;
const PROVIDER_ROUTE_TIMEOUT_MS = 5500;
const PROVIDER_MAX_ATTEMPTS = 2;
const MEDIA_PROBE_TIMEOUT_MS = 3000;
// HLS admission may traverse a signed master playlist, a child playlist, and
// two media segments through the same-origin relay. Give that bounded chain
// its own budget instead of aborting immediately after a slow outer playlist.
const HLS_MEDIA_PROBE_TIMEOUT_MS = 5000;
// FlixHQ and the anime lanes are healthy direct routes. Their signed HLS
// canary may need to fetch a master, a child playlist, and media bytes through
// the local relay, so let that chain use the same realistic 12-14 second lane
// as the provider request instead of the slow-provider 5.5 second budget.
const HEALTHY_DIRECT_MEDIA_PROBE_TIMEOUT_MS = 12_000;
const MEDIA_PROBE_MAX_ATTEMPTS = 2;
const MEDIA_PROBE_RETRY_DELAY_MS = 250;
const MEDIA_DURATION_PROBE_TIMEOUT_MS = 7000;
const HLS_CANARY_MAX_PLAYLIST_DEPTH = 2;
const HLS_CANARY_READ_BYTES = 1024;
const HLS_CANARY_VARIANT_SAMPLES = 3;
// A stale high-bitrate variant must not consume the complete media-canary
// budget before a lower, healthy rendition gets a chance. The parent probe
// signal still bounds the whole route; this child budget only advances to the
// next approved variant promptly.
const HLS_CANARY_VARIANT_TIMEOUT_MS = 4_000;
const HLS_CANARY_SEGMENT_SAMPLES = 2;
// A route may need one healthy 14-second lane plus a bounded slow-provider
// fallback. Keep this aggregate budget separate from each provider's deadline
// so a failed FlixHQ handshake does not cancel the next approved route, but do
// not replay the entire provider ladder after the inner per-route retries have
// already run. Replaying the ladder was the source of 40-50s dead-episode
// spinners on desktop.
const RESOLUTION_DEADLINE_MS = 22_000;
const RESOLUTION_MAX_ATTEMPTS = 1;
const RESOLUTION_RETRY_DELAY_MS = 650;
const RESOLVER_EGRESS_COOLDOWN_FALLBACK_MS = 10 * 60 * 1000;
// The worker can return a short, structured retry window while a shared
// provider incident is cooling down. Keep a conservative client-side floor so
// a stale or optimistic upstream value cannot cause a request storm, but do
// not discard the signal and fall back to ten minutes every time.
const PROVIDER_RETRY_AFTER_MIN_MS = 60_000;
const PROVIDER_RETRY_AFTER_MAX_MS = 30 * 60 * 1000;
const PROVIDER_COOLDOWN_MS = 45_000;
// A stale local cooldown must not turn into a hard playback denial. When every
// candidate is cooling down, make a small, ordered recovery probe instead of
// hammering all providers or returning before an approved route is attempted.
const RECOVERY_PROBE_PROVIDER_COUNT = 3;
const providerCooldowns = new Map<string, number>();
let resolverEgressBlockedUntil = 0;
const PROVIDER_STATS_KEY = 'vm_direct_provider_stats_v1';
const PROVIDER_STATS_CAP = 24;

function getProviderRouteTimeoutMs(provider: string, kind: 'movie' | 'tv' | 'anime'): number {
  const fallback = provider === 'flixhq' || kind === 'anime'
    ? HEALTHY_DIRECT_ROUTE_TIMEOUT_MS
    : PROVIDER_ROUTE_TIMEOUT_MS;
  return getProviderTimeoutMs(provider, fallback);
}

function getProviderRequestTimeoutMs(provider: string, kind: 'movie' | 'tv' | 'anime'): number {
  const fallback = provider === 'flixhq' || kind === 'anime'
    ? HEALTHY_DIRECT_REQUEST_TIMEOUT_MS
    : PROVIDER_REQUEST_TIMEOUT_MS;
  return Math.min(getProviderTimeoutMs(provider, fallback), fallback);
}

function getProviderMediaProbeTimeoutMs(provider: string, kind: 'movie' | 'tv' | 'anime'): number {
  return provider === 'flixhq' || kind === 'anime'
    ? HEALTHY_DIRECT_MEDIA_PROBE_TIMEOUT_MS
    : HLS_MEDIA_PROBE_TIMEOUT_MS;
}

class ProviderRequestError extends Error {
  readonly status: number | null;
  readonly retryable: boolean;
  readonly code: string;
  readonly retryAfterMs: number | null;

  constructor(
    message: string,
    status: number | null,
    retryable: boolean,
    code = '',
    retryAfterMs: number | null = null,
  ) {
    super(message);
    this.name = 'ProviderRequestError';
    this.status = status;
    this.retryable = retryable;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * The Pages resolver uses this response for a shared, short-lived provider
 * incident. The current edge can report that incident either as the newer
 * provider_playback_paused envelope or as provider_rate_limited before the
 * shared resolver-egress cooldown has been recorded. Route selection treats
 * this as advisory: it still tries the bounded provider-origin recovery lane
 * and every approved fallback that fits the resolution budget. This helper
 * remains useful for the outer retry loop and for explaining the final
 * failure without starting a second full ladder.
 */
export function isSharedProviderPlaybackPaused(error: unknown): boolean {
  const message = error instanceof Error ? error.message : '';
  const providerCode = error instanceof ProviderRequestError ? error.code : '';
  const sharedRateLimitEnvelope = providerCode === 'provider_playback_paused'
    || (providerCode === 'provider_rate_limited' && isResolverEgressBlocked());
  return sharedRateLimitEnvelope
    || /provider_playback_paused|approved provider routes recover|new playback is temporarily unavailable/i.test(message)
    || (isResolverEgressBlocked() && /provider_rate_limited|rate.?limit|cooling down/i.test(message));
}

type PlaybackProbeReporter = (
  failureCategory: PlaybackFailureCategory,
  detail?: string,
) => void;

async function classifyPlaybackResponseFailure(response: Response): Promise<PlaybackFailureCategory> {
  if (response.status === 408 || response.status === 504) return 'timeout';
  if (response.status === 404 || response.status === 410) return 'episode_not_found';
  if (response.status === 403) {
    try {
      const body = (await response.clone().text()).slice(0, 600);
      if (/approved media relay|allowlist|approved media|not on the approved/i.test(body)) {
        return 'relay_allowlist_blocked';
      }
    } catch {
      // The status remains an upstream error when the relay body is unreadable.
    }
  }
  return 'upstream_http_error';
}

function classifyPlaybackError(
  error: unknown,
  fallback: PlaybackFailureCategory = 'upstream_http_error',
): PlaybackFailureCategory {
  if (error instanceof ProviderRequestError) {
    if (error.status === 408 || error.status === 504 || /timed out/i.test(error.message)) return 'timeout';
    if (error.status === 404 || error.status === 410 || /episode.*(?:not found|missing)|no .*episode/i.test(error.message)) {
      return 'episode_not_found';
    }
    if (error.status === 403 && /approved media relay|allowlist|approved media/i.test(error.message)) {
      return 'relay_allowlist_blocked';
    }
  }
  if (error instanceof Error && /timed out|timeout|aborted/i.test(error.message)) return 'timeout';
  if (error instanceof Error && /episode.*(?:not found|missing)|no .*episode/i.test(error.message)) {
    return 'episode_not_found';
  }
  return fallback;
}

export function classifyPlaybackFailureReason(reason: string): PlaybackFailureCategory {
  return classifyPlaybackError(new Error(reason), 'hls_manifest_error');
}

function preferPlaybackFailureCategory(
  current: PlaybackFailureCategory | undefined,
  next: PlaybackFailureCategory,
): PlaybackFailureCategory {
  const priority: Record<PlaybackFailureCategory, number> = {
    episode_not_found: 1,
    upstream_http_error: 2,
    hls_manifest_error: 3,
    timeout: 4,
    relay_allowlist_blocked: 5,
  };
  return !current || priority[next] > priority[current] ? next : current;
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

/**
 * Return the order for a movie/TV resolver pass without letting a stale
 * explicit server choice turn into a single-provider failure. Desktop has an
 * independent local FlixHQ lane, so give it the first opportunity before the
 * Catflix/VidNest lanes that have recently been timing out. Browser builds
 * retain the user's explicit route preference.
 */
function orderMovieTvProviders(
  requestedProvider: string,
  defaultProviderOrder: string[],
  healthyProviders: string[],
): string[] {
  const ranked = rankProviders(healthyProviders);
  if (isTauriRuntime() && healthyProviders.includes('flixhq')) {
    // TV recovery must give the independent Blue VOD/Ophim lane its next
    // opportunity after FlixHQ. Learned provider scores are still useful for
    // the remaining aliases, but allowing them to move several slow VidNest
    // lanes ahead of Blue VOD can consume the aggregate resolution budget
    // before a legitimate second route is attempted.
    const preferredDesktopOrder = ['flixhq', 'lamda'];
    return [
      ...preferredDesktopOrder.filter(provider => healthyProviders.includes(provider)),
      ...ranked.filter(provider => !preferredDesktopOrder.includes(provider)),
    ];
  }

  if (defaultProviderOrder.includes(requestedProvider) && healthyProviders.includes(requestedProvider)) {
    return [requestedProvider, ...ranked.filter(provider => provider !== requestedProvider)];
  }

  return ranked;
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

function getMediaProxyUrl(
  url: string,
  headers: Record<string, string> = {},
  audio?: AnimeAudioMode,
): string {
  const origin = globalThis.location?.origin || 'https://view.maxxtopia.com';
  let relayUrl: URL;
  try {
    const configured = getDesktopRelayBaseUrl()
      || RELAY_BUILD_ENV?.VITE_RELAY_BASE_URL?.trim()
      || DEFAULT_MEDIA_RELAY_BASE_URL;
    relayUrl = new URL(configured, origin);
    // Accept the operator-friendly bare VPS origin while keeping one
    // canonical endpoint for rewritten HLS child playlists and segments.
    if (relayUrl.hostname === 'relay.maxxtopia.com' && relayUrl.pathname === '/') {
      relayUrl.pathname = '/stream';
    }
    const isSameOrigin = relayUrl.origin === origin;
    const isLocalDevelopmentRelay = relayUrl.protocol === 'http:'
      && /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0)$/i.test(relayUrl.hostname);
    if (relayUrl.protocol !== 'https:' && !isSameOrigin && !isLocalDevelopmentRelay) {
      throw new Error('Relay base URL must use HTTPS.');
    }
  } catch {
    relayUrl = new URL(DEFAULT_MEDIA_RELAY_BASE_URL, origin);
  }
  relayUrl.search = '';
  relayUrl.hash = '';
  relayUrl.searchParams.set('source', url);
  relayUrl.searchParams.set('headers', JSON.stringify(headers));
  if (audio) relayUrl.searchParams.set('audio', audio);
  return relayUrl.toString();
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
    || /^(?:\d{3,4}p|4k|8k|hd|fhd|full hd|sd|english|english original|japanese|main|original|sub|dub|moviebox|hianime|gogoanime|lamda|prime|flixhq|videasy|zeta|catflix|megavid|megacloud|megavid english dub|megavid japanese subtitles|megacloud english dub|megacloud japanese subtitles|inline|attachment|binary|video mp4|application mp4)$/.test(normalized);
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
  const urls = [
    candidate?.url,
    candidate?.file,
    payload?.url,
    ...(Array.isArray(payload?.all_urls) ? payload.all_urls : []),
    ...(Array.isArray(payload?.streams) ? payload.streams.map((s: any) => s?.url || s?.file) : []),
  ].filter((value): value is string => typeof value === 'string');
  if (provider === 'flixhq') {
    return urls.some(sourceUrl => {
      try {
        const source = new URL(sourceUrl);
        if (source.protocol !== 'https:') return false;
        if (isFlixHqDirectMediaSource(source) || isFlixHqCdnMediaSource(source)) return true;
        if (!isFlixHqWorkerMediaHost(source.hostname)) return false;
        // The outer ss-cf master can carry a provider-specific variant map and
        // therefore cannot always be decoded locally. Retain the existing
        // narrow /hls/*.m3u8 admission for that wrapper, while accepting
        // decoded child/segment sources through the shared relay policy.
        return decodeFlixHqWorkerSource(source) !== null
          || (source.pathname.startsWith('/hls/') && /\.m3u8$/i.test(source.pathname));
      } catch {
        return false;
      }
    });
  }
  if (provider === 'catflix' || provider === 'filxer' || provider === 'zeta' || provider === 'delta' || provider === 'videasy' || provider === 'lamda' || provider === 'moviebox' || provider === 'prime') {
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

function isResolverRateLimitBlock(
  status: number,
  detail: string,
  code = '',
  directFallbackAllowed = false,
): boolean {
  return (status === 403 || status === 503)
    && (code === 'provider_rate_limited' || code === 'provider_circuit_open'
      // The Pages resolver deliberately returns a short-lived pause while a
      // shared provider incident is active. A hand-pinned movie route can try
      // the browser-safe direct resolver instead of treating that pause as a
      // permanent title failure. The native probe below is still mandatory.
      || (code === 'provider_playback_paused'
        && (directFallbackAllowed || /approved provider routes recover/i.test(detail)))
      || /ip blocked|rate.?limit|excessive|cooling down/i.test(detail));
}

function clampProviderRetryAfterMs(value: unknown): number | null {
  const milliseconds = Number(value);
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return null;
  return Math.min(
    PROVIDER_RETRY_AFTER_MAX_MS,
    Math.max(PROVIDER_RETRY_AFTER_MIN_MS, Math.round(milliseconds)),
  );
}

function parseProviderRetryAfterMs(value: unknown): number | null {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return clampProviderRetryAfterMs(seconds * 1000);
}

export function getProviderRetryDelayMs(detail: string, retryAfterMs: number | null = null): number {
  const structured = clampProviderRetryAfterMs(retryAfterMs);
  if (structured !== null) return structured;

  const minutes = Number(/(\d+)\s*m/i.exec(detail)?.[1] || 0);
  const seconds = Number(/(\d+)\s*s/i.exec(detail)?.[1] || 0);
  const parsed = (minutes * 60 + seconds) * 1000;
  return parsed > 0 ? parsed : RESOLVER_EGRESS_COOLDOWN_FALLBACK_MS;
}

function rememberResolverEgressBlock(detail: string, retryAfterMs: number | null = null): void {
  resolverEgressBlockedUntil = Math.max(
    resolverEgressBlockedUntil,
    Date.now() + getProviderRetryDelayMs(detail, retryAfterMs),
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
  resolverEndpoint?: string,
): Promise<DirectProviderResult> {
  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0) {
    return { ok: false, status: null, detail: `Provider ${provider} direct request timed out.` };
  }

  const directOriginUrl = new URL(withStreamNonce(`${getDirectProviderBase()}/${path}`));
  const directResolutionKind: 'movie' | 'tv' | 'anime' = /^(?:aniwave_hls\/|hianime\/|animehub\/)/i.test(path)
    ? 'anime'
    : 'tv';
  directOriginUrl.searchParams.set('dt_retry', String(Date.now()));
  const targets = [
    // When the shared Worker egress is the failing layer, let the viewer's
    // browser try the exact approved resolver path. VidNest currently exposes
    // CORS for these JSON routes, but this remains a bounded recovery attempt;
    // the payload still has to pass every downstream identity/audio/media gate.
    { url: directOriginUrl.toString(), label: 'provider-origin' },
    ...(!isTauriRuntime() && resolverEndpoint
      ? [{
        url: (() => {
          const relayUrl = new URL(
            resolverEndpoint,
            globalThis.location?.origin || 'https://view.maxxtopia.com',
          );
          relayUrl.searchParams.set('direct', '1');
          relayUrl.searchParams.set('dt_retry', String(Date.now()));
          return relayUrl.toString();
        })(),
        label: 'same-origin-relay',
      }]
      : []),
  ];
  let lastFailure: DirectProviderResult = {
    ok: false,
    status: null,
    detail: `Provider ${provider} direct request was unavailable.`,
  };

  for (const target of targets) {
    for (let targetAttempt = 0; targetAttempt < DIRECT_PROVIDER_MAX_ATTEMPTS; targetAttempt += 1) {
      const remainingTargetMs = deadline - Date.now();
      if (remainingTargetMs <= 0) break;
      const controller = new AbortController();
      const timeout = globalThis.setTimeout(
        () => controller.abort(),
        Math.min(getProviderRequestTimeoutMs(provider, directResolutionKind), remainingTargetMs),
      );
      let retryTarget = false;
      try {
        const response = await fetch(target.url, {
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
          const code = typeof body?.code === 'string' ? body.code : '';
          lastFailure = {
            ok: false,
            status: response.status,
            detail: `${target.label}: ${getProviderErrorDetail(body) || `HTTP ${response.status}`}`,
          };
          retryTarget = TRANSIENT_PROVIDER_STATUSES.has(response.status)
            && !NON_RETRYABLE_PROVIDER_CODES.has(code);
        } else {
          try {
            return { ok: true, payload: await decryptVidNestPayload(body) };
          } catch {
            lastFailure = {
              ok: false,
              status: response.status,
              detail: `${target.label}: Provider response could not be decoded.`,
            };
          }
        }
      } catch (error) {
        lastFailure = {
          ok: false,
          status: null,
          detail: `${target.label}: ${error instanceof Error && error.name === 'AbortError'
            ? `Provider ${provider} direct request timed out.`
            : `Provider ${provider} direct request was unavailable.`}`,
        };
        retryTarget = true;
      } finally {
        globalThis.clearTimeout(timeout);
      }

      if (!retryTarget || targetAttempt === DIRECT_PROVIDER_MAX_ATTEMPTS - 1) break;
      const retryDelay = Math.min(DIRECT_PROVIDER_RETRY_DELAY_MS, Math.max(0, deadline - Date.now()));
      if (retryDelay <= 0) break;
      await new Promise(resolve => globalThis.setTimeout(resolve, retryDelay));
    }
  }

  return lastFailure;
}

async function probeDirectPlayback(
  playback: DirectPlayback,
  identity?: DirectPlaybackIdentity,
  requireContentIdentity = false,
  allowUnsupportedVideoCodec = false,
  deadline?: number,
  reportFailure?: PlaybackProbeReporter,
  mediaProbeTimeoutMs?: number,
): Promise<boolean> {
  if (hasUnsafeMediaMarker(playback.url, playback.label, playback.language)
    || hasKnownAdMediaReference([playback.url, playback.label, playback.language].join(' '))) {
    reportFailure?.('hls_manifest_error', 'Rejected unsafe or known ad media marker.');
    return false;
  }
  // Anime providers sometimes return an otherwise valid HLS master whose
  // child playlist points at a known ad/camera edge. Reject that before the
  // browser mounts it, just as we do for movie and TV routes.
  const rejectAdMedia = identity?.kind === 'movie'
    || identity?.kind === 'tv'
    || identity?.kind === 'anime';

  for (let attempt = 0; attempt < MEDIA_PROBE_MAX_ATTEMPTS; attempt += 1) {
    const probeTimeoutMs = playback.type === 'hls'
      ? (mediaProbeTimeoutMs ?? HLS_MEDIA_PROBE_TIMEOUT_MS)
      : MEDIA_PROBE_TIMEOUT_MS;
    const remainingMs = deadline === undefined
      ? probeTimeoutMs
      : Math.min(
        probeTimeoutMs,
        Math.max(0, deadline - Date.now()),
      );
    if (remainingMs <= 0) {
      reportFailure?.('timeout', 'Media probe budget expired.');
      return false;
    }
    const controller = new AbortController();
    const timeout = globalThis.setTimeout(
      () => controller.abort(),
      remainingMs,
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
      if (!response.ok) {
        const failureCategory = await classifyPlaybackResponseFailure(response);
        reportFailure?.(failureCategory, `Media probe HTTP ${response.status}.`);
      }
      if (response.ok) {
        if (identity && requireContentIdentity) {
          const contentDisposition = response.headers.get('content-disposition') || '';
          if (contentDisposition && !matchesProviderIdentity(contentDisposition, identity, identity.kind === 'tv')) {
            reportFailure?.('episode_not_found', 'Media content-disposition did not match the requested identity.');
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
            if (identity?.kind === 'anime'
              && !hlsAudioMatchesRequestedLanguage(manifest, playback.language)) {
              reportFailure?.('episode_not_found', 'HLS manifest did not contain the requested anime audio.');
              return false;
            }
            const playableUrl = await probeHlsCanary(
              manifest,
              playback.url,
              controller.signal,
              identity ? getMinimumPlayableDurationSeconds(identity.kind, identity.expectedDurationSeconds) : 0,
              rejectAdMedia,
              allowUnsupportedVideoCodec,
              reportFailure,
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
            reportFailure?.('hls_manifest_error', 'HLS manifest or media canary was not playable.');
          } else {
            reportFailure?.('hls_manifest_error', 'Response was not an admissible HLS manifest.');
          }
        } else if (response.status === 200 || response.status === 206) {
          await response.body?.cancel().catch(() => undefined);
          const playable = !identity || await probeNativeMediaDuration(playback, identity, deadline);
          if (!playable) reportFailure?.('hls_manifest_error', 'Native media duration probe failed.');
          return playable;
        }
      }
    } catch (error) {
      // A provider can publish a valid token before its edge is ready. Use
      // one bounded retry, then move on to the next verified route.
      reportFailure?.(
        classifyPlaybackError(error, 'hls_manifest_error'),
        error instanceof Error ? error.message : 'Media probe failed.',
      );
    } finally {
      globalThis.clearTimeout(timeout);
    }

    if (attempt < MEDIA_PROBE_MAX_ATTEMPTS - 1) {
      const retryDelay = deadline === undefined
        ? MEDIA_PROBE_RETRY_DELAY_MS
        : Math.min(MEDIA_PROBE_RETRY_DELAY_MS, Math.max(0, deadline - Date.now()));
      if (retryDelay <= 0) {
        reportFailure?.('timeout', 'Media probe retry budget expired.');
        return false;
      }
      await new Promise(resolve => globalThis.setTimeout(resolve, retryDelay));
    }
  }
  reportFailure?.('hls_manifest_error', 'Media probe exhausted its bounded attempts.');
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
  deadline?: number,
): Promise<boolean> {
  if (playback.type !== 'mp4' || typeof document === 'undefined') return true;

  const remainingMs = deadline === undefined
    ? MEDIA_DURATION_PROBE_TIMEOUT_MS
    : Math.min(MEDIA_DURATION_PROBE_TIMEOUT_MS, Math.max(0, deadline - Date.now()));
  if (remainingMs <= 0) return false;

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
    const timeout = globalThis.setTimeout(() => finish(false), remainingMs);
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
  reportFailure?: PlaybackProbeReporter,
): Promise<string | null> {
  if (rejectAdMedia && hasKnownAdMediaReference(manifest)) {
    reportFailure?.('hls_manifest_error', 'HLS media playlist contained a known ad media reference.');
    return null;
  }
  const mediaUris = hlsMediaUris(manifest, HLS_CANARY_SEGMENT_SAMPLES);
  if (mediaUris.length === 0) {
    reportFailure?.('hls_manifest_error', 'HLS media playlist contained no media segments.');
    return null;
  }
  if (minimumDurationSeconds > 0 && getHlsPlaylistDurationSeconds(manifest) < minimumDurationSeconds) {
    reportFailure?.('episode_not_found', 'HLS media playlist was shorter than the requested title threshold.');
    return null;
  }

  for (const mediaUri of mediaUris) {
    let mediaUrl: string;
    try {
      mediaUrl = new URL(mediaUri, baseUrl).toString();
    } catch {
      reportFailure?.('hls_manifest_error', 'HLS media segment URL was invalid.');
      return null;
    }
    if (rejectAdMedia && hasKnownAdMediaReference(mediaUrl)) {
      reportFailure?.('hls_manifest_error', 'HLS media segment matched a known ad media reference.');
      return null;
    }

    const response = await fetch(mediaUrl, {
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.apple.mpegurl,*/*',
        Range: `bytes=0-${HLS_CANARY_READ_BYTES - 1}`,
      },
      signal,
    });
    if (!response.ok) {
      reportFailure?.(await classifyPlaybackResponseFailure(response), `HLS media segment HTTP ${response.status}.`);
      return null;
    }

    const contentType = response.headers.get('content-type') || '';
    if (/mpegurl/i.test(contentType) || isHlsPlaylistUrl(mediaUrl)) {
      reportFailure?.('hls_manifest_error', 'HLS media segment resolved to another playlist.');
      return null;
    }
    const bytes = await readMediaCanaryChunk(response, signal);
    if (!isPlayableMediaChunk(bytes, contentType)) {
      reportFailure?.('hls_manifest_error', 'HLS media segment did not contain playable bytes.');
      return null;
    }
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

function hlsSupportedVariantUris(
  manifest: string,
  limit: number,
  allowUnsupportedVideoCodec = false,
): string[] {
  const lines = manifest.split(/\r?\n/).map(line => line.trim());
  const variants: Array<{
    uri: string;
    width: number;
    height: number;
    bandwidth: number;
    order: number;
  }> = [];
  let lastStreamInf = '';
  let order = 0;
  for (const line of lines) {
    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      lastStreamInf = line;
    } else if (line.length > 0 && !line.startsWith('#')) {
      if (lastStreamInf) {
        const match = lastStreamInf.match(/CODECS="([^"]+)"/i);
        const codecs = match ? match[1] : '';
        if (codecs && !allowUnsupportedVideoCodec && !isCodecSupported(codecs)) {
          lastStreamInf = '';
          continue;
        }
      }
      if (!variants.some(variant => variant.uri === line)) {
        const resolution = lastStreamInf.match(/(?:^|,)RESOLUTION=(\d+)x(\d+)/i);
        const bandwidth = lastStreamInf.match(/(?:^|,)AVERAGE-BANDWIDTH=(\d+)(?:,|$)/i)
          || lastStreamInf.match(/(?:^|,)BANDWIDTH=(\d+)(?:,|$)/i);
        variants.push({
          uri: line,
          width: resolution ? Number(resolution[1]) : 0,
          height: resolution ? Number(resolution[2]) : 0,
          bandwidth: bandwidth ? Number(bandwidth[1]) : 0,
          order: order++,
        });
      }
      lastStreamInf = '';
    }
  }
  // Some FlixHQ masters rotate a dead 2160p/1080p rendition ahead of a
  // healthy 480p rendition. Prefer the smallest explicitly described video
  // first so recovery reaches a real media lane before spending the route
  // budget on stale high-bitrate URLs. Keep the original order as the final
  // tie-breaker and never admit more than the existing bounded sample count.
  return variants
    .sort((left, right) => {
      const leftPixels = left.width > 0 && left.height > 0
        ? left.width * left.height
        : Number.POSITIVE_INFINITY;
      const rightPixels = right.width > 0 && right.height > 0
        ? right.width * right.height
        : Number.POSITIVE_INFINITY;
      return leftPixels - rightPixels
        || (left.bandwidth || Number.POSITIVE_INFINITY) - (right.bandwidth || Number.POSITIVE_INFINITY)
        || left.order - right.order;
    })
    .slice(0, limit)
    .map(variant => variant.uri);
}

async function probeHlsPlaylist(
  manifest: string,
  baseUrl: string,
  signal: AbortSignal,
  depth: number,
  minimumDurationSeconds: number,
  rejectAdMedia = false,
  allowUnsupportedVideoCodec = false,
  reportFailure?: PlaybackProbeReporter,
): Promise<string | null> {
  if (rejectAdMedia && hasKnownAdMediaReference(manifest)) {
    reportFailure?.('hls_manifest_error', 'HLS playlist contained a known ad media reference.');
    return null;
  }
  if (!isHlsMasterPlaylist(manifest)) {
    return probeHlsMediaPlaylist(
      manifest,
      baseUrl,
      signal,
      minimumDurationSeconds,
      rejectAdMedia,
      reportFailure,
    );
  }
  if (depth >= HLS_CANARY_MAX_PLAYLIST_DEPTH - 1) {
    reportFailure?.('hls_manifest_error', 'HLS playlist nesting exceeded the canary depth.');
    return null;
  }

  const variantUris = hlsSupportedVariantUris(
    manifest,
    HLS_CANARY_VARIANT_SAMPLES,
    allowUnsupportedVideoCodec,
  );
  if (variantUris.length === 0) {
    reportFailure?.('hls_manifest_error', 'HLS master playlist contained no supported variants.');
    return null;
  }

  for (const variantUri of variantUris) {
    let variantUrl: string;
    try {
      variantUrl = new URL(variantUri, baseUrl).toString();
    } catch {
      reportFailure?.('hls_manifest_error', 'HLS variant URL was invalid.');
      continue;
    }
    if (rejectAdMedia && hasKnownAdMediaReference(variantUrl)) {
      reportFailure?.('hls_manifest_error', 'HLS variant matched a known ad media reference.');
      continue;
    }

    const variantController = new AbortController();
    const abortVariant = () => variantController.abort();
    const variantTimeout = globalThis.setTimeout(
      abortVariant,
      HLS_CANARY_VARIANT_TIMEOUT_MS,
    );
    signal.addEventListener('abort', abortVariant, { once: true });
    try {
      const response = await fetch(variantUrl, {
        cache: 'no-store',
        headers: { Accept: 'application/vnd.apple.mpegurl,*/*' },
        signal: variantController.signal,
      });
      if (!response.ok) {
        reportFailure?.(await classifyPlaybackResponseFailure(response), `HLS variant HTTP ${response.status}.`);
        continue;
      }

      const contentType = response.headers.get('content-type') || '';
      if (!/mpegurl/i.test(contentType) && !isHlsPlaylistUrl(variantUrl)) {
        reportFailure?.('hls_manifest_error', 'HLS variant response was not a playlist.');
        continue;
      }
      const childManifest = await response.text();
      if (
        !childManifest.trimStart().startsWith('#EXTM3U')
        || hasUnsafeMediaMarker(childManifest)
        || (rejectAdMedia && hasKnownAdMediaReference(childManifest))
      ) {
        reportFailure?.('hls_manifest_error', 'HLS variant body was not an admissible manifest.');
        continue;
      }
      const playableUrl = await probeHlsPlaylist(
        childManifest,
        variantUrl,
        variantController.signal,
        depth + 1,
        minimumDurationSeconds,
        rejectAdMedia,
        allowUnsupportedVideoCodec,
        reportFailure,
      );
      if (playableUrl) return playableUrl;
    } catch (error) {
      if (!signal.aborted) {
        reportFailure?.(
          classifyPlaybackError(error, 'hls_manifest_error'),
          error instanceof Error ? error.message : 'HLS variant probe failed.',
        );
      }
    } finally {
      globalThis.clearTimeout(variantTimeout);
      signal.removeEventListener('abort', abortVariant);
    }
  }

  reportFailure?.('hls_manifest_error', 'No HLS variant passed the bounded media canary.');
  return null;
}

async function probeHlsCanary(
  initialManifest: string,
  initialUrl: string,
  signal: AbortSignal,
  minimumDurationSeconds = 0,
  rejectAdMedia = false,
  allowUnsupportedVideoCodec = false,
  reportFailure?: PlaybackProbeReporter,
): Promise<string | null> {
  return probeHlsPlaylist(
    initialManifest,
    initialUrl,
    signal,
    0,
    minimumDurationSeconds,
    rejectAdMedia,
    allowUnsupportedVideoCodec,
    reportFailure,
  );
}

function asDirectPlayback(
  stream: any,
  language: DirectPlayback['language'],
  options: {
    proxy?: boolean;
    allowedHost?: string;
    allowedHosts?: readonly string[];
    providerProxy?: boolean;
    allowLowQuality?: boolean;
    audio?: AnimeAudioMode;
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
  if (options.rejectAdMedia && (
    isKnownAdMediaUrl(parsedSource)
    || hasKnownAdMediaReference([
      sourceUrl,
      stream.quality,
      stream.label,
      stream.name,
      stream.title,
      stream.filename,
      stream.fileName,
    ].filter(value => typeof value === 'string').join(' '))
  )) return null;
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
    : getMediaProxyUrl(relaySource, sourceHeaders, options.audio);

  return {
    url,
    type,
    label: stream.language || 'English',
    language,
    provider: '',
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
  resolutionKind: 'movie' | 'tv' | 'anime' = 'tv',
): Promise<any> {
  let lastError: Error | null = null;
  let directFallbackAttempted = false;

  // Tauri has a local loopback resolver for normal operation, but it must not
  // become a second copy of the shared provider-health gate. Start recovery at
  // the approved provider origin, then use the loopback lane only if there is
  // still time left. Browser builds keep their same-origin route first unless
  // the resolver has already signalled an egress incident.
  // The provider-prefixed direct path is a browser recovery lane. Tauri's
  // loopback resolver already exposes the canonical /movie or /tv route and
  // must remain the only desktop egress path so its relay policy and header
  // stripping stay in force.
  if (directPath && !getDesktopResolverBaseUrl() && isResolverEgressBlocked()) {
    directFallbackAttempted = true;
    const direct = await fetchDirectProviderPayload(directPath, provider, deadline, endpoint);
    if (direct.ok) return direct.payload;
    lastError = new ProviderRequestError(
      `Direct provider request failed (${direct.status ?? 'network'}). ${direct.detail}`,
      direct.status,
      direct.status === null || TRANSIENT_PROVIDER_STATUSES.has(direct.status),
    );
    if (isResolverEgressBlocked() && !isTauriRuntime()) throw lastError;
    if (deadline - Date.now() <= 0) throw lastError;
  }

  for (let attempt = 0; attempt < PROVIDER_MAX_ATTEMPTS; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new ProviderRequestError('Provider resolution timed out.', null, false);
    }

    const controller = new AbortController();
    const timeout = globalThis.setTimeout(
      () => controller.abort(),
      Math.min(getProviderRequestTimeoutMs(provider, resolutionKind), remainingMs),
    );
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
      const retryAfterMs = parseProviderRetryAfterMs(body?.retryAfterSeconds);
      const resolverBlocked = isResolverRateLimitBlock(
        response.status,
        detailText,
        code,
        body?.directFallbackAllowed === true,
      );
      const resolverTransient = TRANSIENT_PROVIDER_STATUSES.has(response.status)
        || (response.status >= 500 && response.status <= 599);
      if (
        directPath
        && !directFallbackAttempted
        && !getDesktopResolverBaseUrl()
        && (resolverBlocked || resolverTransient)
      ) {
        directFallbackAttempted = true;
        if (resolverBlocked) rememberResolverEgressBlock(detailText, retryAfterMs);
        const direct = await fetchDirectProviderPayload(directPath, provider, deadline, endpoint);
        if (direct.ok) {
          // A successful direct route after a resolver 5xx/timeout means the
          // title is recoverable and the shared resolver edge is the broken
          // part. Skip that edge for the next bounded recovery attempts.
          if (!resolverBlocked) rememberResolverEgressBlock('resolver upstream unavailable');
          return direct.payload;
        }
      }
      const detail = detailText ? ` ${detailText}` : '';
      const requestError = new ProviderRequestError(
        `Provider request failed (${response.status}).${detail}`,
        response.status,
        TRANSIENT_PROVIDER_STATUSES.has(response.status) && !NON_RETRYABLE_PROVIDER_CODES.has(code),
        code,
        retryAfterMs,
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
            ? `Provider ${provider} timed out while resolving this ${resolutionKind === 'movie' ? 'movie' : 'episode'}.`
            : 'Provider request failed.',
          null,
          true,
        );
      lastError = requestError;
      if (
        directPath
        && !directFallbackAttempted
        && !getDesktopResolverBaseUrl()
        && requestError.retryable
      ) {
        directFallbackAttempted = true;
        const direct = await fetchDirectProviderPayload(directPath, provider, deadline, endpoint);
        if (direct.ok) {
          rememberResolverEgressBlock('resolver network unavailable');
          return direct.payload;
        }
      }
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

function shouldPromoteIndependentAnimeFallback(error: unknown): boolean {
  if (!(error instanceof ProviderRequestError)) return false;
  return (error.status !== null && error.status >= 500)
    || (error.status === null && /timed out|unavailable/i.test(error.message));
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

type ParsedVidNestRoute = NonNullable<ReturnType<typeof parseVidNestRoute>>;

function routeMatchesIdentity(
  route: ParsedVidNestRoute,
  identity: DirectPlaybackIdentity,
): boolean {
  return route.kind === identity.kind
    || (route.kind === 'anime'
      && identity.kind === 'movie'
      && identity.allowAnimeRouteForMovie === true);
}

function lastPlaybackFailureCategory(diagnostics: PlaybackDiagnostics): PlaybackFailureCategory {
  for (let index = diagnostics.attempts.length - 1; index >= 0; index -= 1) {
    const category = diagnostics.attempts[index].failureCategory;
    if (category) return category;
  }
  return 'upstream_http_error';
}

export function isDirectVidNestRoute(embedUrl: string): boolean {
  return parseVidNestRoute(embedUrl) !== null;
}

export async function resolveDirectVidNestPlayback(
  embedUrl: string,
  identity?: DirectPlaybackIdentity,
): Promise<DirectPlayback | null> {
  await initializeDesktopPlayback();
  const route = parseVidNestRoute(embedUrl);
  if (!route) return null;
  const diagnostics = createPlaybackDiagnostics(embedUrl, route, identity);

  if (identity) {
    const quarantine = getPlaybackQuarantine(identity);
    if (quarantine) {
      const retryMinutes = Math.max(1, Math.ceil((quarantine.expiresAt - Date.now()) / 60_000));
      throw new Error(`Playback is temporarily quarantined after failed verification. Retry in about ${retryMinutes} minute${retryMinutes === 1 ? '' : 's'}.`);
    }
  }

  let lastError: unknown = null;
  const hasExplicitProviderRoute = (() => {
    try {
      return new URL(embedUrl).searchParams.has('server');
    } catch {
      return false;
    }
  })();
  // The inner resolver loop already gives healthy direct routes one automatic
  // transient retry and the media canary has its own bounded second pass. Do
  // not repeat the entire provider-fallback loop: it reopens cooled-down
  // providers and was the source of the long desktop spinner.
  const maxAttempts = hasExplicitProviderRoute ? 1 : RESOLUTION_MAX_ATTEMPTS;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const playback = identity
        ? await resolveDirectVidNestPlaybackWithIdentity(embedUrl, identity, diagnostics)
        : await resolveDirectVidNestPlaybackUncached(embedUrl, diagnostics, identity);
      if (playback || attempt === maxAttempts - 1) {
        finishPlaybackDiagnostics(
          diagnostics,
          playback ? 'success' : 'failed',
          playback ? undefined : lastPlaybackFailureCategory(diagnostics),
        );
        if (playback && identity) clearPlaybackQuarantine(identity);
        if (!playback && identity && routeMatchesIdentity(route, identity)) {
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
        : error instanceof Error
          && /timed out|temporarily|unavailable|upstream|network|provider request failed/i.test(error.message);
      if (isSharedProviderPlaybackPaused(error) || !retryable || attempt === maxAttempts - 1) {
        finishPlaybackDiagnostics(diagnostics, 'failed', lastPlaybackFailureCategory(diagnostics));
        throw error;
      }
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
  if (metadata) {
    const anilistId = metadata.anilistId ?? metadata.anilist_id;
    if (anilistId !== undefined && String(anilistId) !== route.id) return false;

    const episode = metadata.episode ?? metadata.episodeNumber ?? metadata.episode_number;
    if (episode !== undefined && Number(episode) !== Number(route.episode)) return false;
  }

  const payloadAudio = classifyAnimeAudioEvidence(payload, metadata);
  if (payloadAudio === route.audio) return true;
  if (payloadAudio !== 'unknown') return false;

  // Some independently admitted anime resolvers put the audio declaration on
  // the source record only. Use that explicit source evidence when the
  // envelope itself is silent; never turn an unknown source into a dub/sub
  // match merely because the requested route says /dub or /sub.
  const sources = Array.isArray(payload?.sources)
    ? payload.sources
    : Array.isArray(payload?.multiSrc) ? payload.multiSrc : [];
  return sources.some((source: any) => matchesRequestedAnimeAudio(
    route.audio!,
    payload,
    metadata,
    source,
  ));
}

async function resolveAnimePlayback(
  route: AnimePlaybackRoute,
  diagnostics: PlaybackDiagnostics,
  identity?: DirectPlaybackIdentity,
): Promise<DirectPlayback | null> {
  if (!route.episode || !route.audio) return null;

  const providerRoutes: Array<{
    id: 'gogoanime' | 'aniwave' | 'megaplay' | 'anitaku' | 'hianime';
    directPath?: string;
  }> = [
    // Aniwave currently publishes title-bound HLS on the rotating Dragonbyte
    // and Roburnt edges. The relay admits those hosts narrowly and this lane
    // is more stable in a browser than the Megacloud/Gogo edge for long VOD.
    {
      id: 'aniwave',
      directPath: `aniwave_hls/${route.id}/${route.episode}/${route.audio}`,
    },
    // Keep GogoAnime immediately behind the independent Aniwave lane. Its
    // response and first segment remain valid for both audio modes, but its
    // browser-facing edge has shown intermittent later-segment 403/503s.
    { id: 'gogoanime' },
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
  ];
  // Steel Ball Run's two AniList stage IDs and Black Clover S5 are served by
  // the independently admitted MegaVid/Gogo lane. Put those exact routes
  // first so a stale shared resolver edge cannot consume the bounded native
  // admission budget before the known-good source is tried. Keep the normal
  // order for every other anime until its own provider evidence justifies a
  // change.
  const orderedProviderRoutes = new Set(['190327', '195604', '210482']).has(route.id)
    ? [
      ...providerRoutes.filter(candidate => candidate.id === 'gogoanime'),
      ...providerRoutes.filter(candidate => candidate.id !== 'gogoanime'),
    ]
    : providerRoutes;
  const scope = `anime:${route.id}:${route.episode}:${route.audio}`;
  const healthyRoutes = orderedProviderRoutes.filter(({ id }) => !isProviderCoolingDown(id, scope));
  const recoveryRoutes = healthyRoutes.length > 0
    ? healthyRoutes
    : orderedProviderRoutes.slice(0, RECOVERY_PROBE_PROVIDER_COUNT);
  if (recoveryRoutes.length === 0) {
    throw new ProviderRequestError(
      'No approved anime recovery route is configured.',
      503,
      false,
      'provider_circuit_open',
    );
  }
  const pendingRoutes = [...recoveryRoutes];
  const deadline = Date.now() + RESOLUTION_DEADLINE_MS;
  let lastProviderError: unknown = null;

  while (pendingRoutes.length > 0) {
    const providerRoute = pendingRoutes.shift()!;
    const providerDeadline = Math.min(deadline, Date.now() + getProviderRouteTimeoutMs(providerRoute.id, 'anime'));
    const endpoint = `${getDirectResolverBase()}/anime/${route.id}/${route.episode}/${route.audio}`
      + `?server=${encodeURIComponent(providerRoute.id)}`;
    const activeAttempt = beginPlaybackRouteAttempt(diagnostics, providerRoute.id, {
      kind: 'anime',
      provider: providerRoute.id,
      id: route.id,
      episode: route.episode,
    });
    let routeSucceeded = false;
    let routeFailureCategory: PlaybackFailureCategory | undefined;
    let routeFailureDetail = '';
    const reportRouteFailure: PlaybackProbeReporter = (category, detail) => {
      routeFailureCategory = preferPlaybackFailureCategory(routeFailureCategory, category);
      if (detail) routeFailureDetail = detail;
    };
    try {
      const payload = await fetchProviderPayload(
        endpoint,
        providerRoute.id,
        providerDeadline,
        providerRoute.directPath,
        'anime',
      );
      const metadata = getAnimePayloadMetadata(payload);
      const providerIdentity = `${getProviderIdentityText(payload)} ${getProviderIdentityText(metadata)}`.trim();
      if (!animePayloadMatchesRoute(payload, route)
        || (identity && hasProviderIdentitySignal(payload)
          && (hasUnsafeMediaMarker(providerIdentity)
            || !matchesProviderIdentity(providerIdentity, identity, false)))) {
        reportRouteFailure('episode_not_found', 'Provider payload did not match the requested anime episode/audio.');
        reportMediaFailure(providerRoute.id);
        recordProviderOutcome(providerRoute.id, false);
        continue;
      }

      const sources = Array.isArray(payload?.sources)
        ? payload.sources
        : Array.isArray(payload?.multiSrc) ? payload.multiSrc : [];
      const sourceCandidates = sources.filter((candidate: any) => {
        if (!candidate?.file && !candidate?.url) return false;
        return matchesRequestedAnimeAudio(route.audio!, payload, metadata, candidate);
      });
      if (sourceCandidates.length === 0) {
        reportRouteFailure('episode_not_found', 'Provider returned no source for the requested anime audio.');
      }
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
          { allowLowQuality: identity?.allowLowQuality, audio: route.audio },
        );
        if (playback && await probeDirectPlayback(
          playback,
          identity,
          false,
          false,
          providerDeadline,
          reportRouteFailure,
          getProviderMediaProbeTimeoutMs(providerRoute.id, 'anime'),
        )) {
          routeSucceeded = true;
          recordProviderOutcome(providerRoute.id, true);
          return { ...playback, provider: providerRoute.id };
        }
      }

      if (!routeFailureCategory) reportRouteFailure('hls_manifest_error', 'No candidate passed the native media canary.');
      reportMediaFailure(providerRoute.id);
      recordProviderOutcome(providerRoute.id, false);
    } catch (error) {
      reportRouteFailure(
        classifyPlaybackError(error),
        error instanceof Error ? error.message : 'Provider route failed.',
      );
      lastProviderError = error;
      rememberProviderFailure(providerRoute.id, error, scope);
      recordProviderOutcome(providerRoute.id, false);
      // A shared health pause is advisory. Continue to the next approved
      // anime route while retaining the exact local diagnostics for the one
      // that failed.
      // A shared resolver edge can burn most of the anime budget before the
      // independent MegaVid/Gogo lane is reached. Promote that lane after a
      // bounded upstream failure; its own identity and HLS canary checks still
      // decide whether the returned media is admitted.
      if (providerRoute.id !== 'gogoanime' && shouldPromoteIndependentAnimeFallback(error)) {
        const fallbackIndex = pendingRoutes.findIndex(candidate => candidate.id === 'gogoanime');
        if (fallbackIndex > 0) {
          const [fallbackRoute] = pendingRoutes.splice(fallbackIndex, 1);
          pendingRoutes.unshift(fallbackRoute);
        }
      }
    } finally {
      finishPlaybackRouteAttempt(
        diagnostics,
        activeAttempt,
        routeSucceeded ? 'success' : 'failed',
        routeSucceeded ? undefined : routeFailureCategory || 'upstream_http_error',
        routeSucceeded ? undefined : routeFailureDetail,
      );
    }
  }

  if (lastProviderError) throw lastProviderError;
  return null;
}

async function resolveDirectVidNestPlaybackWithIdentity(
  embedUrl: string,
  identity: DirectPlaybackIdentity,
  diagnostics: PlaybackDiagnostics,
): Promise<DirectPlayback | null> {
  const route = parseVidNestRoute(embedUrl);
  if (!route || !routeMatchesIdentity(route, identity)) return null;

  if (route.kind === 'anime') {
    let animePlayback: DirectPlayback | null = null;
    let animeError: unknown = null;
    try {
      animePlayback = await resolveAnimePlayback({ ...route, kind: 'anime' }, diagnostics, identity);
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

  // The current TV route audit shows the Blue VOD/Lamda edge returning clean
  // English-original media while several earlier edges spend the resolver
  // budget on 403 manifests or 5xx circuit responses. Put Lamda on the fast
  // path for TV, while retaining every approved fallback and all native
  // identity/media checks below.
  const defaultProviderOrder = route.kind === 'tv'
    ? ['flixhq', 'lamda', 'catflix', 'filxer', 'delta', 'videasy', 'moviebox', 'prime', 'zeta']
    : ['flixhq', 'catflix', 'filxer', 'delta', 'videasy', 'moviebox', 'prime', 'zeta', 'lamda'];
  const preferredProviders = route.provider && defaultProviderOrder.includes(route.provider)
    ? [route.provider, ...defaultProviderOrder.filter(provider => provider !== route.provider)]
    : defaultProviderOrder;
  // A resolver outage for one episode must not suppress the same provider for
  // every other title. Keep the circuit breaker, but scope it to the exact
  // requested route so neighboring episodes can still use a healthy edge.
  const providerScope = `${route.kind}:${route.id}:${route.season || ''}:${route.episode || ''}`;
  const healthyProviders = preferredProviders.filter(provider => !isProviderCoolingDown(provider, providerScope));
  const recoveryProviders = healthyProviders.length > 0
    ? healthyProviders
    : preferredProviders.slice(0, RECOVERY_PROBE_PROVIDER_COUNT);
  if (recoveryProviders.length === 0) {
    throw new ProviderRequestError(
      'No approved movie or TV recovery route is configured.',
      503,
      false,
      'provider_circuit_open',
    );
  }
  // Browser builds honor the explicit catalog/server choice. Desktop builds
  // intentionally override that stale choice with the local FlixHQ lane
  // first, then continue through the bounded approved fallbacks.
  const providerOrder = applyProviderRuntimeOrder(orderMovieTvProviders(route.provider, defaultProviderOrder, recoveryProviders));
  const deadline = Date.now() + RESOLUTION_DEADLINE_MS;
  let lastProviderError: unknown = null;
  let identityRejected = false;
  let mediaRejected = false;
  let hevcFallbackCandidate: { playback: DirectPlayback; provider: string } | null = null;

  for (const provider of providerOrder) {
    if (Date.now() >= deadline) break;
    const providerDeadline = Math.min(deadline, Date.now() + getProviderRouteTimeoutMs(provider, route.kind));
    const providerPath = route.kind === 'movie'
      ? 'movie/' + route.id
      : 'tv/' + route.id + '/' + route.season + '/' + route.episode;
    const endpoint = getDirectResolverBase() + '/' + providerPath
      + '?server=' + encodeURIComponent(provider);
    const directProviderRoute = getDirectProviderRoute(provider, route.kind);
    const directProviderPath = directProviderRoute
      ? directProviderRoute + '/' + providerPath
      : undefined;
    let providerHasDeferredHevc = false;
    const activeAttempt = beginPlaybackRouteAttempt(diagnostics, provider, route);
    let routeSucceeded = false;
    let routeFailureCategory: PlaybackFailureCategory | undefined;
    let routeFailureDetail = '';
    const reportRouteFailure: PlaybackProbeReporter = (category, detail) => {
      routeFailureCategory = preferPlaybackFailureCategory(routeFailureCategory, category);
      if (detail) routeFailureDetail = detail;
    };
    try {
      const payload = await fetchProviderPayload(endpoint, provider, providerDeadline, directProviderPath, route.kind);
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
          reportRouteFailure(
            route.kind === 'tv' ? 'episode_not_found' : 'upstream_http_error',
            'Provider identity did not match the requested title or episode.',
          );
          identityRejected = true;
          return false;
        }
        return true;
      };
      const probeCandidate = async (
        playback: DirectPlayback,
      ): Promise<'native' | 'hevc' | 'failed'> => {
        if (await probeDirectPlayback(
          playback,
          identity,
          false,
          false,
          providerDeadline,
          reportRouteFailure,
          getProviderMediaProbeTimeoutMs(provider, route.kind),
        )) return 'native';
        // Keep unsupported HLS codecs out of the normal admission path. If
        // the candidate passes every other bounded manifest/segment check,
        // hold it in reserve while the resolver finishes searching for an
        // AVC/H.264 route. The player may use HEVC only when no native route
        // survived, and its own one-shot WASM fallback remains the last step.
        if (
          playback.type === 'hls'
          && await probeDirectPlayback(
            playback,
            identity,
            false,
            true,
            providerDeadline,
            reportRouteFailure,
            getProviderMediaProbeTimeoutMs(provider, route.kind),
          )
        ) {
          if (!hevcFallbackCandidate) {
            hevcFallbackCandidate = { playback, provider };
          }
          providerHasDeferredHevc = true;
          return 'hevc';
        }
        return 'failed';
      };

      if (provider === 'lamda') {
        const englishStreams = streams.filter((stream: any) => {
          const language = String(stream?.language || '').toLowerCase();
          return (language === 'english' || language === 'original' || language.includes('original') || language.includes('english') || language === 'main')
            && (stream?.url || stream?.file);
        });
        for (const english of englishStreams) {
          if (!verifyIdentity(english, true)) continue;
          const playback = asDirectPlayback(english, 'English original', {
            allowLowQuality: identity.allowLowQuality,
            rejectAdMedia: true,
          });
          if (!playback) {
            reportRouteFailure('hls_manifest_error', 'Provider returned no admissible stream for this route.');
            mediaRejected = true;
            continue;
          }
          const probeResult = await probeCandidate(playback);
          if (probeResult === 'native') {
            routeSucceeded = true;
            recordProviderOutcome(provider, true);
            return { ...playback, provider };
          }
          if (probeResult === 'failed') mediaRejected = true;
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
          const originalPlayback = asDirectPlayback(english, 'English original', {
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
            reportRouteFailure('hls_manifest_error', 'Provider returned no admissible stream for this route.');
            mediaRejected = true;
            continue;
          }
          const probeResult = await probeCandidate(originalPlayback);
          if (probeResult === 'native') {
            routeSucceeded = true;
            recordProviderOutcome(provider, true);
            return { ...originalPlayback, provider };
          }
          if (probeResult === 'failed') mediaRejected = true;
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
          }, 'English', {
            proxy: true,
            allowedHosts: MOVIEBOX_MEDIA_HOSTS,
            allowLowQuality: identity.allowLowQuality,
          });
          if (!playback) {
            reportRouteFailure('hls_manifest_error', 'Provider returned no admissible stream for this route.');
            mediaRejected = true;
            continue;
          }
          const probeResult = await probeCandidate(playback);
          if (probeResult === 'native') {
            routeSucceeded = true;
            recordProviderOutcome(provider, true);
            return { ...playback, provider };
          }
          if (probeResult === 'failed') mediaRejected = true;
        }
      } else if (provider === 'videasy' || provider === 'zeta' || provider === 'catflix' || provider === 'delta' || provider === 'filxer' || provider === 'flixhq') {
        const streamEntries: Array<{
          url: string;
          headers?: Record<string, string>;
          label?: string;
          identitySource: unknown;
        }> = [];
        if (Array.isArray(payload?.streams)) {
          for (const s of payload.streams) {
            const u = s?.url || s?.file;
            if (typeof u === 'string') {
              streamEntries.push({
                url: u,
                headers: s?.headers || payload?.headers,
                label: s?.label || s?.quality || payload?.label,
                identitySource: s,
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
              identitySource: payload,
            });
          }
        }

        if (streamEntries.length === 0) {
          reportRouteFailure(
            route.kind === 'tv' ? 'episode_not_found' : 'upstream_http_error',
            'Provider returned no candidate stream for this route.',
          );
          identityRejected = true;
          recordProviderOutcome(provider, false);
          continue;
        }
        for (const entry of streamEntries) {
          const identityCandidate = entry.identitySource || { url: entry.url };
          if (!verifyIdentity(identityCandidate, true)) continue;
          if (provider === 'flixhq' && !hasRouteBoundDirectIdentity(payload, identityCandidate, provider)) {
            reportRouteFailure('episode_not_found', 'FlixHQ did not return a route-bound source for this episode.');
            mediaRejected = true;
            continue;
          }
          const allowedHost = provider === 'videasy' ? ALTERNATE_HLS_MEDIA_HOSTS.videasy : undefined;
          const playback = asDirectPlayback({
            url: entry.url,
            type: 'hls',
            quality: entry.label,
            label: 'English original catalog fallback',
            headers: entry.headers || {},
          }, 'English original', {
            proxy: true,
            allowedHost,
            // Zeta's signed claritybusinessacademy.site route already carries
            // the provider headers and returns AVC/H.264. Wrapping it in the
            // generic Megacloud proxy changes the HLS contract and produces a
            // 200 response that is not a playable manifest in Chromium.
            providerProxy: false,
            allowLowQuality: identity.allowLowQuality,
            rejectAdMedia: true,
          });
          if (!playback) {
            reportRouteFailure('hls_manifest_error', 'Provider returned no admissible HLS source for this route.');
            mediaRejected = true;
            continue;
          }
          const probeResult = await probeCandidate(playback);
          if (probeResult === 'native') {
            routeSucceeded = true;
            recordProviderOutcome(provider, true);
            return { ...playback, provider };
          }
          if (probeResult === 'failed') mediaRejected = true;
        }
      }

      if (!providerHasDeferredHevc) {
        if (!routeFailureCategory) reportRouteFailure('hls_manifest_error', 'No candidate passed the native media canary.');
        reportMediaFailure(provider);
        recordProviderOutcome(provider, false);
      }
    } catch (error) {
      reportRouteFailure(
        classifyPlaybackError(error),
        error instanceof Error ? error.message : 'Provider route failed.',
      );
      lastProviderError = error;
      rememberProviderFailure(provider, error, providerScope);
      recordProviderOutcome(provider, false);
      // A shared health pause is advisory. Continue the bounded provider
      // ladder; fail closed only if identity or native media admission fails.
    } finally {
      finishPlaybackRouteAttempt(
        diagnostics,
        activeAttempt,
        routeSucceeded ? 'success' : 'failed',
        routeSucceeded ? undefined : routeFailureCategory || 'upstream_http_error',
        routeSucceeded ? undefined : routeFailureDetail,
      );
    }
  }

  // A structurally valid HEVC route is better than exposing an unrelated
  // title, but it must never outrank a clean AVC route. Return it only after
  // every approved provider has had its normal native chance.
  const deferredHevcCandidate = hevcFallbackCandidate as {
    playback: DirectPlayback;
    provider: string;
  } | null;
  if (deferredHevcCandidate) {
    recordProviderOutcome(deferredHevcCandidate.provider, true);
    return { ...deferredHevcCandidate.playback, provider: deferredHevcCandidate.provider };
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
  diagnostics: PlaybackDiagnostics,
  identity?: DirectPlaybackIdentity,
): Promise<DirectPlayback | null> {
  const route = parseVidNestRoute(embedUrl);
  if (!route) return null;

  if (route.kind === 'anime') {
    let animePlayback: DirectPlayback | null = null;
    let animeError: unknown = null;
    try {
      animePlayback = await resolveAnimePlayback({ ...route, kind: 'anime' }, diagnostics, identity);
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
  const defaultProviderOrder = route.kind === 'tv'
    ? ['flixhq', 'lamda', 'catflix', 'filxer', 'delta', 'videasy', 'moviebox', 'prime', 'zeta']
    : ['flixhq', 'catflix', 'filxer', 'delta', 'videasy', 'moviebox', 'prime', 'zeta', 'lamda'];
  const preferredProviders = route.provider && defaultProviderOrder.includes(route.provider)
    ? [route.provider, ...defaultProviderOrder.filter(provider => provider !== route.provider)]
    : defaultProviderOrder;
  const providerScope = `${route.kind}:${route.id}:${route.season || ''}:${route.episode || ''}`;
  const healthyProviders = preferredProviders.filter(provider => !isProviderCoolingDown(provider, providerScope));
  const recoveryProviders = healthyProviders.length > 0
    ? healthyProviders
    : preferredProviders.slice(0, RECOVERY_PROBE_PROVIDER_COUNT);
  if (recoveryProviders.length === 0) {
    throw new ProviderRequestError(
      'No approved movie or TV recovery route is configured.',
      503,
      false,
      'provider_circuit_open',
    );
  }
  // Browser builds preserve an explicit route as the first attempt. Desktop
  // builds use the local FlixHQ-first order from orderMovieTvProviders, while
  // local success/failure scores still rank the remaining silent fallbacks.
  const providerOrder = applyProviderRuntimeOrder(orderMovieTvProviders(route.provider, defaultProviderOrder, recoveryProviders));
  const deadline = Date.now() + RESOLUTION_DEADLINE_MS;
  let lastProviderError: unknown = null;
  let hevcFallbackCandidate: { playback: DirectPlayback; provider: string } | null = null;

  for (const provider of providerOrder) {
    if (Date.now() >= deadline) break;
    const providerDeadline = Math.min(deadline, Date.now() + getProviderRouteTimeoutMs(provider, route.kind));
    const providerPath = route.kind === 'movie'
      ? `movie/${route.id}`
      : `tv/${route.id}/${route.season}/${route.episode}`;
    const endpoint = `${getDirectResolverBase()}/${providerPath}?server=${encodeURIComponent(provider)}`;
    const directProviderRoute = getDirectProviderRoute(provider, route.kind);
    const directProviderPath = directProviderRoute
      ? `${directProviderRoute}/${providerPath}`
      : undefined;
    let providerHasDeferredHevc = false;
    const activeAttempt = beginPlaybackRouteAttempt(diagnostics, provider, route);
    let routeSucceeded = false;
    let routeFailureCategory: PlaybackFailureCategory | undefined;
    let routeFailureDetail = '';
    const reportRouteFailure: PlaybackProbeReporter = (category, detail) => {
      routeFailureCategory = preferPlaybackFailureCategory(routeFailureCategory, category);
      if (detail) routeFailureDetail = detail;
    };

    try {
      const payload = await fetchProviderPayload(endpoint, provider, providerDeadline, directProviderPath, route.kind);
      const streams = providerStreams(payload, provider);
      const probeCandidate = async (
        playback: DirectPlayback,
      ): Promise<'native' | 'hevc' | 'failed'> => {
        if (await probeDirectPlayback(
          playback,
          identity,
          false,
          false,
          providerDeadline,
          reportRouteFailure,
          getProviderMediaProbeTimeoutMs(provider, route.kind),
        )) return 'native';
        if (
          playback.type === 'hls'
          && await probeDirectPlayback(
            playback,
            identity,
            false,
            true,
            providerDeadline,
            reportRouteFailure,
            getProviderMediaProbeTimeoutMs(provider, route.kind),
          )
        ) {
          if (!hevcFallbackCandidate) {
            hevcFallbackCandidate = { playback, provider };
          }
          providerHasDeferredHevc = true;
          return 'hevc';
        }
        return 'failed';
      };

      if (provider === 'lamda') {
        const english = streams.find((stream: any) => {
          const language = String(stream?.language || '').toLowerCase();
          return (language === 'english' || language === 'original' || language.includes('original') || language.includes('english') || language === 'main')
            && (stream?.url || stream?.file);
        });
        const playback = asDirectPlayback(english, 'English original', {
          rejectAdMedia: true,
        });
        if (playback) {
          const probeResult = await probeCandidate(playback);
          if (probeResult === 'native') {
            routeSucceeded = true;
            recordProviderOutcome(provider, true);
            return { ...playback, provider };
          }
        }
        if (!providerHasDeferredHevc) {
          reportMediaFailure(provider);
          recordProviderOutcome(provider, false);
        }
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
        const englishPlayback = asDirectPlayback(english, 'English', {
          providerProxy: english && String(english.type || '').toLowerCase() !== 'mp4',
          rejectAdMedia: true,
        });
          if (englishPlayback) {
            const probeResult = await probeCandidate(englishPlayback);
            if (probeResult === 'native') {
              routeSucceeded = true;
              recordProviderOutcome(provider, true);
              return { ...englishPlayback, provider };
            }
          }

        if (route.provider === 'prime' || route.kind === 'tv') {
          const main = streams.find((stream: any) =>
            String(stream?.language || '').toUpperCase() === 'MAIN'
            && stream?.url
            && stream?.type === 'mp4'
          );
          const originalPlayback = asDirectPlayback(main, 'English original', {
            rejectAdMedia: true,
          });
            if (originalPlayback) {
              const probeResult = await probeCandidate(originalPlayback);
              if (probeResult === 'native') {
                routeSucceeded = true;
                recordProviderOutcome(provider, true);
                return { ...originalPlayback, provider };
              }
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
        }, 'English', { proxy: true, allowedHosts: MOVIEBOX_MEDIA_HOSTS });
        if (playback) {
          const probeResult = await probeCandidate(playback);
          if (probeResult === 'native') {
            routeSucceeded = true;
            recordProviderOutcome(provider, true);
            return { ...playback, provider };
          }
        }
      }

      if (provider === 'videasy' || provider === 'zeta' || provider === 'catflix' || provider === 'delta' || provider === 'filxer' || provider === 'flixhq') {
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
          if (provider === 'flixhq' && !hasRouteBoundDirectIdentity(payload, { url: entry.url }, provider)) {
            reportRouteFailure('episode_not_found', 'FlixHQ did not return a route-bound source for this episode.');
            continue;
          }
          const allowedHost = provider === 'videasy' ? ALTERNATE_HLS_MEDIA_HOSTS.videasy : undefined;
          const playback = asDirectPlayback({
            url: entry.url,
            type: 'hls',
            quality: entry.label,
            label: 'English original catalog fallback',
            headers: entry.headers || {},
          }, 'English original', {
            proxy: true,
            allowedHost,
            // Keep the signed Zeta HLS route direct through our approved relay;
            // the generic provider wrapper returns malformed child playlists.
            providerProxy: false,
            rejectAdMedia: true,
          });
          if (playback) {
            const probeResult = await probeCandidate(playback);
            if (probeResult === 'native') {
              routeSucceeded = true;
              recordProviderOutcome(provider, true);
              return { ...playback, provider };
            }
          }
        }
      }

      if (!providerHasDeferredHevc) {
        if (!routeFailureCategory) reportRouteFailure('hls_manifest_error', 'No candidate passed the native media canary.');
        reportMediaFailure(provider);
        recordProviderOutcome(provider, false);
      }
    } catch (error) {
      reportRouteFailure(
        classifyPlaybackError(error),
        error instanceof Error ? error.message : 'Provider route failed.',
      );
      lastProviderError = error;
      rememberProviderFailure(provider, error, providerScope);
      recordProviderOutcome(provider, false);
    } finally {
      finishPlaybackRouteAttempt(
        diagnostics,
        activeAttempt,
        routeSucceeded ? 'success' : 'failed',
        routeSucceeded ? undefined : routeFailureCategory || 'upstream_http_error',
        routeSucceeded ? undefined : routeFailureDetail,
      );
    }
  }

  const deferredHevcCandidate = hevcFallbackCandidate as {
    playback: DirectPlayback;
    provider: string;
  } | null;
  if (deferredHevcCandidate) {
    recordProviderOutcome(deferredHevcCandidate.provider, true);
    return { ...deferredHevcCandidate.playback, provider: deferredHevcCandidate.provider };
  }

  if (lastProviderError) throw lastProviderError;

  return null;
}
