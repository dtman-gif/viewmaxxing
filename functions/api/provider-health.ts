import { readEdgeJson, writeEdgeJson } from '../_shared/edgeCache';
import { isProviderEnabled, readProviderPolicy, type ProviderRuntimeEnv, type ProviderPolicy } from '../_shared/providerPolicy';
import { readProviderTelemetry } from '../_shared/providerTelemetry';
import {
  VIDNEST_PROVIDER_FAILURE_DOMAIN,
  VIDNEST_PROVIDER_ROUTES,
} from '../_shared/vidnestProviderRoutes';

type ProviderHealthContext = {
  request: Request;
  env: ProviderRuntimeEnv;
};

type Canary = {
  key: string;
  title: string;
  kind: 'movie' | 'tv';
  tmdbId: string;
  season?: number;
  episode?: number;
};

const REQUEST_TIMEOUT_MS = 7000;
const PROBE_DEADLINE_MS = 7000;
const PROBE_MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 150;
const ROTATION_MS = 15 * 60 * 1000;
const HEALTH_CACHE_TTL_MS = 15_000;
const HEALTH_INCIDENT_GATE_TTL_MS = 30_000;
const MIN_SHARED_RATE_LIMITS = 2;
const RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
const VIDNEST_ALPHABET = 'RB0fpH8ZEyVLkv7c2i6MAJ5u3IKFDxlS1NTsnGaqmXYdUrtzjwObCgQP94hoeW+/=';
const MOVIEBOX_MEDIA_HOSTS = new Set(['bcdn.hakunaymatata.com', 'macdn.aoneroom.com']);
const PROVIDER_PROXY_HOST = 'megacloud.animanga.fun';
const HLS_MEDIA_HOSTS = {
  videasy: 'tiktoks.animanga.fun',
} as const;
const MOVIEBOX_REQUEST_HEADERS = {
  'User-Agent': 'Lavf/60.3.100',
};
const LOW_QUALITY_MARKERS = /\b(?:cam|hdcam|camrip|telesync|telecine|hdts|tsrip|watermark)\b/i;

// Keep this list small and rotate it. The monitor should detect a provider
// outage without turning a 15-minute health check into a catalog-wide scrape.
// These are intentionally the titles that exposed the current production
// failures, so a green result is meaningful for the reported canary path.
const CANARIES: Canary[] = [
  { key: 'dune-part-two-movie', title: 'Dune: Part Two', kind: 'movie', tmdbId: '693134' },
  { key: 'snowfall-s1e1', title: 'Snowfall', kind: 'tv', tmdbId: '71694', season: 1, episode: 1 },
  { key: 'breaking-bad-s1e1', title: 'Breaking Bad', kind: 'tv', tmdbId: '1396', season: 1, episode: 1 },
  { key: 'the-boys-s1e1', title: 'The Boys', kind: 'tv', tmdbId: '76479', season: 1, episode: 1 },
  { key: 'stranger-things-s1e1', title: 'Stranger Things', kind: 'tv', tmdbId: '66732', season: 1, episode: 1 },
  { key: 'deadpool-and-wolverine-2024', title: 'Deadpool & Wolverine', kind: 'movie', tmdbId: '533535' },
];

const PROVIDERS = [
  { id: 'lamda', route: VIDNEST_PROVIDER_ROUTES.lamda, failureDomain: VIDNEST_PROVIDER_FAILURE_DOMAIN },
  { id: 'prime', route: VIDNEST_PROVIDER_ROUTES.prime, failureDomain: VIDNEST_PROVIDER_FAILURE_DOMAIN },
  { id: 'moviebox', route: VIDNEST_PROVIDER_ROUTES.moviebox, failureDomain: VIDNEST_PROVIDER_FAILURE_DOMAIN },
  { id: 'videasy', route: VIDNEST_PROVIDER_ROUTES.videasy, failureDomain: VIDNEST_PROVIDER_FAILURE_DOMAIN },
  { id: 'zeta', route: VIDNEST_PROVIDER_ROUTES.zeta, failureDomain: VIDNEST_PROVIDER_FAILURE_DOMAIN },
  { id: 'catflix', route: VIDNEST_PROVIDER_ROUTES.catflix, failureDomain: VIDNEST_PROVIDER_FAILURE_DOMAIN },
] as const;
const APPROVED_FALLBACK_PROVIDER_IDS = new Set(['moviebox', 'videasy', 'zeta', 'catflix']);
// Probe approved fallback routes first. If two routes report the same 403/429
// pattern, the remaining routes are not independent evidence: they share the
// VidNest resolver/egress edge and probing them would amplify the incident.
const HEALTH_PROBE_ORDER = [
  PROVIDERS[4],
  PROVIDERS[5],
  PROVIDERS[0],
  PROVIDERS[2],
  PROVIDERS[3],
  PROVIDERS[1],
] as const;

function json(body: Record<string, unknown>, status: number, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

function decodeVidNestPayload(body: unknown): any {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  if (!record.encrypted) return record;
  if (typeof record.data !== 'string' || record.data.length === 0) return null;

  const indexes = new Map<string, number>();
  [...VIDNEST_ALPHABET].forEach((character, index) => indexes.set(character, index));
  const bytes: number[] = [];
  for (let offset = 0; offset < record.data.length; offset += 4) {
    const chunk = record.data.slice(offset, offset + 4).padEnd(4, '=');
    const values = [...chunk].map(character => indexes.get(character) ?? 64);
    bytes.push((values[0] << 2) | (values[1] >> 4));
    if (values[2] !== 64) bytes.push(((values[1] & 15) << 4) | (values[2] >> 2));
    if (values[3] !== 64) bytes.push(((values[2] & 3) << 6) | values[3]);
  }

  try {
    return JSON.parse(new TextDecoder().decode(new Uint8Array(bytes)));
  } catch {
    return null;
  }
}

function providerStreams(provider: typeof PROVIDERS[number], payload: any): any[] {
  const streams = Array.isArray(payload?.streams) ? payload.streams : [];
  const sources = provider.id === 'prime' && Array.isArray(payload?.sources)
    ? payload.sources
    : [];
  return [...streams, ...sources];
}

function hlsSources(payload: any): string[] {
  const streamUrls = Array.isArray(payload?.streams)
    ? payload.streams.map((s: any) => s?.url || s?.file).filter((u: any) => typeof u === 'string')
    : [];
  return [
    payload?.url,
    ...(Array.isArray(payload?.all_urls) ? payload.all_urls : []),
    ...streamUrls,
  ].filter((source, index, values): source is string =>
    typeof source === 'string' && values.indexOf(source) === index,
  );
}

function hasApprovedRoute(provider: typeof PROVIDERS[number], payload: any): boolean {
  if (provider.id === 'videasy' || provider.id === 'zeta' || provider.id === 'catflix') {
    return hlsSources(payload).some(source => {
      try {
        const sourceUrl = new URL(source);
        return sourceUrl.protocol === 'https:'
          && sourceUrl.pathname.endsWith('.m3u8')
          && (provider.id !== 'videasy' || sourceUrl.hostname === HLS_MEDIA_HOSTS.videasy);
      } catch {
        return false;
      }
    });
  }

  const streams = provider.id === 'moviebox'
    ? (Array.isArray(payload?.url) ? payload.url : []).map((stream: any) => ({
      language: stream?.lang,
      type: stream?.type,
      source: stream?.link,
      quality: stream?.resolution,
      label: stream?.provider,
    }))
    : providerStreams(provider, payload).map((stream: any) => ({
      language: stream?.language,
      type: stream?.type,
      source: stream?.url || stream?.file,
      quality: stream?.quality || stream?.resolution,
      label: stream?.label || stream?.name,
    }));

  return streams.some((stream: any) => {
    if (!stream.source || LOW_QUALITY_MARKERS.test(`${stream.quality || ''} ${stream.label || ''}`)) return false;
    let sourceUrl: URL;
    try {
      sourceUrl = new URL(stream.source);
    } catch {
      return false;
    }
    if (sourceUrl.protocol !== 'https:') return false;

    const language = String(stream.language || '').trim().toLowerCase();
    const type = String(stream.type || '').trim().toLowerCase();
    if (provider.id === 'moviebox') {
      return language === 'english' && type === 'mp4' && MOVIEBOX_MEDIA_HOSTS.has(sourceUrl.hostname);
    }
    return language === 'english'
      || (provider.id === 'prime' && language === 'main' && type === 'mp4');
  });
}

function approvedRouteDetail(provider: typeof PROVIDERS[number], payload: any): string {
  if (provider.id === 'moviebox') return 'English MP4 route accepted';
  if (provider.id === 'videasy' || provider.id === 'zeta' || provider.id === 'catflix') return 'English-catalog HLS route accepted';
  if (provider.id === 'prime'
    && providerStreams(provider, payload).some((stream: any) =>
      String(stream?.language || '').toUpperCase() === 'MAIN' && stream?.type === 'mp4')) {
    return 'MAIN MP4 route accepted';
  }
  return 'English route accepted';
}

async function isApprovedMediaReachable(
  provider: typeof PROVIDERS[number],
  payload: any,
  timeoutMs: number,
  origin: string,
): Promise<boolean> {
  let sources: string[] = [];
  let headers: Record<string, string> = {};

  if (provider.id === 'moviebox') {
    const stream = (Array.isArray(payload?.url) ? payload.url : []).find((candidate: any) =>
      String(candidate?.lang || '').toLowerCase() === 'english'
      && String(candidate?.type || '').toLowerCase() === 'mp4'
      && candidate?.link,
    );
    sources = stream?.link ? [stream.link] : [];
    headers = MOVIEBOX_REQUEST_HEADERS;
  } else if (provider.id === 'videasy' || provider.id === 'zeta' || provider.id === 'catflix') {
    sources = hlsSources(payload);
    headers = payload?.headers && typeof payload.headers === 'object'
      ? Object.fromEntries(Object.entries(payload.headers).filter(([key, value]) =>
        ['Accept', 'Origin', 'Referer', 'User-Agent'].includes(key)
        && typeof value === 'string',
      )) as Record<string, string>
      : {};
  } else {
    // Legacy providers are validated by their explicit stream language/type
    // contract above. Their source hosts are provider-owned and can change;
    // the native resolver performs the final media probe in the browser.
    return true;
  }

  if (sources.length === 0) return false;
  for (const source of sources) {
    let relaySource = source;
    if (provider.id === 'zeta') {
      try {
        const sourceUrl = new URL(source);
        const proxyParams = new URLSearchParams({
          url: sourceUrl.toString(),
          headers: JSON.stringify(headers),
        });
        relaySource = `https://${PROVIDER_PROXY_HOST}/proxy?${proxyParams.toString()}`;
      } catch {
        continue;
      }
    }

    const relayUrl = new URL('/api/vidnest/stream', origin);
    relayUrl.searchParams.set('source', relaySource);
    relayUrl.searchParams.set('headers', JSON.stringify(headers));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(relayUrl.toString(), {
        cache: 'no-store',
        headers: {
          Accept: headers.Accept || (provider.id === 'moviebox' ? 'video/mp4,*/*' : 'application/vnd.apple.mpegurl,*/*'),
          Range: 'bytes=0-1023',
          ...(headers.Origin ? { Origin: headers.Origin } : {}),
          ...(headers.Referer ? { Referer: headers.Referer } : {}),
          ...(headers['User-Agent'] ? { 'User-Agent': headers['User-Agent'] } : {}),
        },
        signal: controller.signal,
      });
      if (!response.ok) continue;
      if (provider.id === 'videasy' || provider.id === 'zeta' || provider.id === 'catflix') {
        if ((await response.text()).trimStart().startsWith('#EXTM3U')) return true;
      } else if (response.status === 200 || response.status === 206) {
        return true;
      }
    } catch {
      // Try the next rotated source while the deadline allows it.
    } finally {
      clearTimeout(timeout);
    }
  }
  return false;
}

function safeDetail(body: unknown, status: number): string {
  if (body && typeof body === 'object' && typeof (body as Record<string, unknown>).error === 'string') {
    return String((body as Record<string, unknown>).error).slice(0, 180);
  }
  return status >= 200 && status < 300 ? 'payload received' : `HTTP ${status}`;
}

function responseStatus(payload: Record<string, any>): number {
  // A canary-only observation is deliberately a successful status response:
  // callers can see the warning without turning a title-specific miss into an
  // outage signal. Only a page-level incident returns 503.
  if (payload.alertLevel === 'page') return 503;
  return payload.alertLevel === 'observe' || payload.status === 'healthy' ? 200 : 503;
}

function retryAfterSeconds(payload: Record<string, any>): number | null {
  const value = Number(payload?.incident?.retryAfterSeconds);
  return Number.isFinite(value) && value > 0 ? Math.ceil(value) : null;
}

function responseHeaders(
  healthHeaders: Record<string, string>,
  payload: Record<string, any>,
): Record<string, string> {
  const retryAfter = retryAfterSeconds(payload);
  return {
    ...healthHeaders,
    ...(retryAfter === null ? {} : { 'retry-after': String(retryAfter) }),
  };
}

function policyHealth(canary: Canary, policy: ProviderPolicy): Record<string, any> {
  const retryAfter = policy.expiresAt
    ? Math.max(1, Math.ceil((policy.expiresAt - Date.now()) / 1000))
    : 30;
  const providers = PROVIDERS.map(provider => ({
    id: provider.id,
    route: provider.route[canary.kind],
    failureDomain: provider.failureDomain,
    ok: false,
    status: 503,
    elapsedMs: 0,
    detail: policy.reason || 'playback paused by runtime policy',
    rateLimited: false,
    circuitOpen: false,
    disabled: true,
  }));
  return {
    service: 'viewmaxxing',
    status: 'down',
    alertLevel: 'page',
    checkedAt: new Date().toISOString(),
    canary: {
      key: canary.key,
      title: canary.title,
      kind: canary.kind,
      season: canary.season,
      episode: canary.episode,
    },
    playbackProof: {
      status: 'unverified',
      scope: 'route-health',
    },
    legacyStatus: 'down',
    approvedFallback: null,
    routeCoverage: {
      approved: 0,
      total: providers.length,
      providers: [],
      failureDomains: {
        approved: [],
        total: [VIDNEST_PROVIDER_FAILURE_DOMAIN],
      },
    },
    policy: {
      version: policy.version,
      disabledProviders: policy.disabledProviders,
      playbackMode: policy.playbackMode,
      reason: policy.reason,
      updatedAt: policy.updatedAt,
      expiresAt: policy.expiresAt,
    },
    userTelemetry: {
      status: 'quiet',
      observedAttempts: 0,
      observedFailures: 0,
      failureRate: null,
    },
    incident: {
      scope: 'provider-network',
      reason: 'runtime-policy',
      retryAfterSeconds: retryAfter,
      fingerprint: `provider-network:runtime-policy:${VIDNEST_PROVIDER_FAILURE_DOMAIN}`,
      failureDomain: VIDNEST_PROVIDER_FAILURE_DOMAIN,
      observedProviderCount: 0,
    },
    providers,
    nextRotationInMs: ROTATION_MS - (Date.now() % ROTATION_MS),
  };
}

type ProbeResult = {
  id: string;
  route: string;
  failureDomain: string;
  ok: boolean;
  status: number;
  elapsedMs: number;
  detail: string;
  rateLimited: boolean;
  circuitOpen: boolean;
  disabled: boolean;
  probeSuppressed?: boolean;
};

function getIncidentFingerprint(
  scope: 'none' | 'provider-network' | 'canary',
  reason: string | null,
  providers: ProbeResult[],
  canary: Canary,
): string | null {
  if (scope === 'none' || !reason) return null;
  const failureDomains = [...new Set(
    providers
      .filter(provider => !provider.disabled && (!provider.ok || provider.rateLimited || provider.circuitOpen))
      .map(provider => provider.failureDomain)
      .filter(Boolean),
  )].sort();
  const domainKey = failureDomains.length > 0 ? failureDomains.join('+') : 'unknown';
  // A provider-network issue is deliberately independent of the rotating
  // title canary. A canary miss remains title-scoped so it does not flap the
  // whole-site incident key.
  const canaryKey = scope === 'canary' ? `:${canary.key}` : '';
  return `${scope}:${reason}:${domainKey}${canaryKey}`;
}

async function probe(
  provider: typeof PROVIDERS[number],
  canary: Canary,
  origin: string,
  policy: ProviderPolicy,
): Promise<ProbeResult> {
  if (!isProviderEnabled(policy, provider.id)) {
    return {
      id: provider.id,
      route: provider.route[canary.kind],
      failureDomain: provider.failureDomain,
      ok: false,
      status: 503,
      elapsedMs: 0,
      detail: 'disabled by runtime policy',
      rateLimited: false,
      circuitOpen: false,
      disabled: true,
    };
  }

  const path = canary.kind === 'movie'
    ? `movie/${canary.tmdbId}`
    : `tv/${canary.tmdbId}/${canary.season}/${canary.episode}`;
  const startedAt = Date.now();
  let attempts = 0;
  let lastStatus = 0;
  let lastDetail = 'provider unavailable';
  let rateLimited = false;
  let circuitOpen = false;

  while (attempts < PROBE_MAX_ATTEMPTS) {
    const remainingMs = PROBE_DEADLINE_MS - (Date.now() - startedAt);
    if (remainingMs <= 0) {
      lastDetail = 'timeout';
      break;
    }

    attempts += 1;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.min(REQUEST_TIMEOUT_MS, remainingMs));

    try {
      const resolverUrl = new URL(`/api/vidnest/${path}`, origin);
      resolverUrl.searchParams.set('server', provider.id);
      const response = await fetch(resolverUrl.toString(), {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'viewmaxxing-provider-health',
        },
        signal: controller.signal,
      });
      const rawBody = await response.text();
      let body: unknown = null;
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = null;
      }
      const code = body && typeof body === 'object' && typeof (body as Record<string, unknown>).code === 'string'
        ? String((body as Record<string, unknown>).code)
        : '';
      rateLimited = rateLimited || response.status === 403 || response.status === 429 || code === 'provider_rate_limited' || code === 'provider_circuit_open';
      circuitOpen = circuitOpen || code === 'provider_circuit_open';
      const payload = response.ok ? decodeVidNestPayload(body) : null;
      const approvedRoute = response.ok
        && payload !== null
        && !(payload && typeof payload === 'object' && 'error' in payload)
        && hasApprovedRoute(provider, payload);
      const mediaReachable = approvedRoute
        ? await isApprovedMediaReachable(provider, payload, Math.max(500, Math.min(REQUEST_TIMEOUT_MS, remainingMs)), origin)
        : false;
      const ok = approvedRoute && mediaReachable;
      if (ok) {
        return {
          id: provider.id,
          route: provider.route[canary.kind],
          failureDomain: provider.failureDomain,
          ok: true,
          status: response.status,
          elapsedMs: Date.now() - startedAt,
          detail: approvedRouteDetail(provider, payload),
          rateLimited: false,
          circuitOpen: false,
          disabled: false,
        };
      }

      lastStatus = response.status;
      lastDetail = response.ok
        ? payload === null
          ? 'invalid payload'
          : !approvedRoute
            ? 'no approved English route'
            : 'approved media route unavailable from this edge'
        : safeDetail(body, response.status);
      if (!RETRYABLE_STATUSES.has(response.status) || rateLimited || attempts >= PROBE_MAX_ATTEMPTS) break;
    } catch (error) {
      lastStatus = 0;
      lastDetail = error instanceof Error && error.name === 'AbortError' ? 'timeout' : 'provider unavailable';
      if (attempts >= PROBE_MAX_ATTEMPTS) break;
    } finally {
      clearTimeout(timeout);
    }

    const retryRemainingMs = PROBE_DEADLINE_MS - (Date.now() - startedAt);
    if (retryRemainingMs <= 0) break;
    await new Promise(resolve => setTimeout(resolve, Math.min(RETRY_DELAY_MS, retryRemainingMs)));
  }

  return {
    id: provider.id,
    route: provider.route[canary.kind],
    failureDomain: provider.failureDomain,
    ok: false,
    status: lastStatus,
    elapsedMs: Date.now() - startedAt,
    detail: attempts > 1 ? `${lastDetail} after ${attempts} attempts` : lastDetail,
    rateLimited,
    circuitOpen,
    disabled: false,
  };
}

function suppressedProbe(provider: typeof PROVIDERS[number], canary: Canary): ProbeResult {
  return {
    id: provider.id,
    route: provider.route[canary.kind],
    failureDomain: provider.failureDomain,
    ok: false,
    status: 0,
    elapsedMs: 0,
    detail: 'Probe suppressed after two shared-upstream rate-limit responses.',
    rateLimited: false,
    circuitOpen: false,
    disabled: false,
    probeSuppressed: true,
  };
}

async function probeProviders(
  canary: Canary,
  origin: string,
  policy: ProviderPolicy,
): Promise<ProbeResult[]> {
  const results: ProbeResult[] = [];
  let rateLimitedCount = 0;

  // Two simultaneous checks are enough to confirm a shared upstream pattern
  // without serializing every healthy pulse. Do not fan out the remaining
  // routes once even one rate-limit response has been observed.
  const firstResults = await Promise.all(
    HEALTH_PROBE_ORDER.slice(0, MIN_SHARED_RATE_LIMITS)
      .map(provider => probe(provider, canary, origin, policy)),
  );
  results.push(...firstResults);
  rateLimitedCount = firstResults.filter(result => result.rateLimited).length;

  if (rateLimitedCount > 0) {
    for (const provider of HEALTH_PROBE_ORDER.slice(MIN_SHARED_RATE_LIMITS)) {
      const result = await probe(provider, canary, origin, policy);
      results.push(result);
      if (result.rateLimited) rateLimitedCount += 1;
      if (rateLimitedCount >= MIN_SHARED_RATE_LIMITS) break;
    }
  } else {
    results.push(...await Promise.all(
      HEALTH_PROBE_ORDER.slice(MIN_SHARED_RATE_LIMITS)
        .map(provider => probe(provider, canary, origin, policy)),
    ));
  }

  if (rateLimitedCount >= MIN_SHARED_RATE_LIMITS) {
    const probedIds = new Set(results.map(result => result.id));
    results.push(...HEALTH_PROBE_ORDER
      .filter(provider => !probedIds.has(provider.id))
      .map(provider => suppressedProbe(provider, canary)));
  }

  const resultById = new Map(results.map(result => [result.id, result]));
  return PROVIDERS.map(provider => resultById.get(provider.id) || suppressedProbe(provider, canary));
}

export const onRequest = async ({ request, env }: ProviderHealthContext): Promise<Response> => {
  const url = new URL(request.url);
  const isManualRefresh = url.searchParams.has('refresh');
  const requestedKey = url.searchParams.get('canary')?.toLowerCase();
  const rotationIndex = Math.floor(Date.now() / ROTATION_MS) % CANARIES.length;
  const canary = CANARIES.find(candidate => candidate.key === requestedKey) || CANARIES[rotationIndex];
  const cacheKey = `canary:${canary.key}`;
  const policy = await readProviderPolicy(env);
  // Check the shared page-level incident before a per-canary hit. A healthy
  // canary cached just before a fleet-wide failure must not reopen the UI
  // while the global gate is still active.
  const incidentGate = await readEdgeJson<Record<string, any>>('provider-health-gate', 'provider-network');
  const cached = await readEdgeJson<Record<string, any>>('provider-health', cacheKey);
  // A manual refresh bypasses browser/CDN response caching. The internal edge
  // probe cache still applies, so one viewer action cannot amplify upstream.
  const healthHeaders = {
    'cache-control': isManualRefresh ? 'no-store' : 'public, max-age=15, stale-while-revalidate=45',
  };
  if (policy.playbackMode === 'browse-only') {
    const pausedHealth = policyHealth(canary, policy);
    return json(pausedHealth, responseStatus(pausedHealth), {
      ...responseHeaders(healthHeaders, pausedHealth),
      'x-viewmaxxing-health-cache': 'runtime-policy',
    });
  }

  // A page-level provider incident is shared briefly across canary keys and
  // edge isolates. This is deliberately best-effort: it reduces a thundering
  // herd without making the health endpoint dependent on a distributed lock.
  if (incidentGate
    && responseStatus(incidentGate) === 503
    && incidentGate.status === 'down'
    && incidentGate.routeCoverage?.approved === 0) {
    return json(incidentGate, responseStatus(incidentGate), {
      ...responseHeaders(healthHeaders, incidentGate),
      'x-viewmaxxing-health-cache': 'incident-gate',
    });
  }
  if (cached) {
    return json(cached, responseStatus(cached), {
      ...responseHeaders(healthHeaders, cached),
      'x-viewmaxxing-health-cache': 'hit',
    });
  }

  const [providers, userTelemetry] = await Promise.all([
    probeProviders(canary, url.origin, policy),
    readProviderTelemetry(env),
  ]);
  const legacyProviders = providers.filter(provider => provider.id === 'lamda' || provider.id === 'prime');
  const legacyHealthy = legacyProviders.every(provider => provider.ok);
  const legacyStatus = legacyHealthy
    ? 'healthy'
    : legacyProviders.some(provider => provider.ok) ? 'degraded' : 'down';
  const fallback = providers.find(provider =>
    (provider.id === 'moviebox' || provider.id === 'videasy' || provider.id === 'zeta' || provider.id === 'catflix') && provider.ok,
  );
  // Health is about whether the app still has an approved native route. Keep
  // the legacy Lamda/Prime state visible so upstream repair is still obvious,
  // but do not page while the English MovieBox fallback is serving users.
  const healthy = providers.some(provider => provider.ok);
  const status = healthy ? 'healthy' : 'down';
  // Lamda and Prime remain visible as legacyStatus, but they are already
  // known to be degraded in production. They cannot be independent outage
  // evidence for a page; only approved fallback routes can promote a
  // title-specific miss into a provider incident.
  const approvedFallbackProviders = providers.filter(provider => APPROVED_FALLBACK_PROVIDER_IDS.has(provider.id));
  const rateLimitedProviders = approvedFallbackProviders.filter(provider => provider.rateLimited).length;
  const sharedUpstreamRateLimit = providers.filter(provider => provider.rateLimited).length >= MIN_SHARED_RATE_LIMITS;
  const directProviderIncident = sharedUpstreamRateLimit
    || rateLimitedProviders >= 2
    || approvedFallbackProviders.some(provider => provider.circuitOpen);
  const providerNetworkFailureCount = approvedFallbackProviders.filter(provider => !provider.disabled
    && !provider.ok
    && (provider.status === 0 || provider.status >= 500 || provider.rateLimited || provider.circuitOpen)).length;
  const userTelemetryIncident = userTelemetry.status === 'elevated';
  const providerNetworkIncident = directProviderIncident || userTelemetryIncident || providerNetworkFailureCount >= 2;
  const allPlaybackProvidersDisabled = !healthy
    && PROVIDERS.every(provider => policy.disabledProviders.includes(provider.id));
  const incidentReason = directProviderIncident
    ? 'rate_limited'
    : userTelemetryIncident
      ? 'user-failures'
      : providerNetworkFailureCount >= 2
        ? 'provider-network'
      : allPlaybackProvidersDisabled
        ? 'runtime-policy'
        : healthy ? null : 'no-approved-route';
  const approvedProviders = providers.filter(provider => provider.ok).map(provider => provider.id);
  const partialRouteCoverage = healthy && approvedProviders.length < providers.length;
  const alertLevel = healthy
    ? partialRouteCoverage ? 'observe' : 'none'
    : providerNetworkIncident || allPlaybackProvidersDisabled ? 'page' : 'observe';
  const incidentScope: 'none' | 'provider-network' | 'canary' = providerNetworkIncident
    ? 'provider-network'
    : healthy ? 'none' : 'canary';
  const incidentProviders = providers.filter(provider =>
    !provider.disabled && (!provider.ok || provider.rateLimited || provider.circuitOpen),
  );
  const incidentFailureDomains = [...new Set(incidentProviders.map(provider => provider.failureDomain))].sort();
  const incidentFingerprint = getIncidentFingerprint(incidentScope, incidentReason, providers, canary);
  const approvedFailureDomains = [...new Set(
    providers.filter(provider => provider.ok).map(provider => provider.failureDomain),
  )].sort();
  const totalFailureDomains = [...new Set(providers.map(provider => provider.failureDomain))].sort();

  const health = {
    service: 'viewmaxxing',
    status,
    alertLevel,
    checkedAt: new Date().toISOString(),
    canary: {
      key: canary.key,
      title: canary.title,
      kind: canary.kind,
      season: canary.season,
      episode: canary.episode,
    },
    playbackProof: {
      status: 'unverified',
      scope: 'route-health',
    },
    legacyStatus,
    approvedFallback: fallback?.id || null,
    routeCoverage: {
      approved: approvedProviders.length,
      total: providers.length,
      providers: approvedProviders,
      failureDomains: {
        approved: approvedFailureDomains,
        total: totalFailureDomains,
      },
    },
    policy: {
      version: policy.version,
      disabledProviders: policy.disabledProviders,
      playbackMode: policy.playbackMode,
      reason: policy.reason,
      updatedAt: policy.updatedAt,
      expiresAt: policy.expiresAt,
    },
    userTelemetry,
    incident: {
      scope: incidentScope,
      reason: incidentReason,
      retryAfterSeconds: directProviderIncident ? 20 : null,
      fingerprint: incidentFingerprint,
      failureDomain: incidentFailureDomains.length === 1 ? incidentFailureDomains[0] : null,
      observedProviderCount: incidentProviders.length,
    },
    probe: {
      strategy: 'shared-upstream-bounded',
      attempted: providers.filter(provider => !provider.probeSuppressed).length,
      suppressed: providers.filter(provider => provider.probeSuppressed).length,
      sharedRateLimitObserved: sharedUpstreamRateLimit,
    },
    providers,
    nextRotationInMs: ROTATION_MS - (Date.now() % ROTATION_MS),
  };

  await writeEdgeJson('provider-health', cacheKey, health, HEALTH_CACHE_TTL_MS);
  if (health.status === 'down' && health.routeCoverage.approved === 0 && health.alertLevel === 'page') {
    await writeEdgeJson('provider-health-gate', 'provider-network', health, HEALTH_INCIDENT_GATE_TTL_MS);
  }
  return json(health, responseStatus(health), responseHeaders(healthHeaders, health));
};
