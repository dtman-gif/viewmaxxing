import { readEdgeJson, writeEdgeJson } from '../_shared/edgeCache';
import { isProviderEnabled, readProviderPolicy, type ProviderRuntimeEnv, type ProviderPolicy } from '../_shared/providerPolicy';
import { readProviderTelemetry } from '../_shared/providerTelemetry';
import { VIDNEST_PROVIDER_ROUTES } from '../_shared/vidnestProviderRoutes';

type ProviderHealthContext = {
  request: Request;
  env: ProviderRuntimeEnv;
};

type Canary = {
  key: string;
  title: string;
  tmdbId: string;
  season: number;
  episode: number;
};

const REQUEST_TIMEOUT_MS = 7000;
const PROBE_DEADLINE_MS = 7000;
const PROBE_MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 150;
const ROTATION_MS = 15 * 60 * 1000;
const HEALTH_CACHE_TTL_MS = 15_000;
const RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
const VIDNEST_ALPHABET = 'RB0fpH8ZEyVLkv7c2i6MAJ5u3IKFDxlS1NTsnGaqmXYdUrtzjwObCgQP94hoeW+/=';
const MOVIEBOX_MEDIA_HOST = 'bcdn.hakunaymatata.com';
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
// failures, so a green result is meaningful for the reported TV path.
const CANARIES: Canary[] = [
  { key: 'teen-titans-s1e1', title: 'Teen Titans', tmdbId: '604', season: 1, episode: 1 },
  { key: 'avatar-s1e2', title: 'Avatar: The Last Airbender', tmdbId: '246', season: 1, episode: 2 },
  { key: 'emperors-new-school-s1e1', title: "The Emperor's New School", tmdbId: '4623', season: 1, episode: 1 },
  { key: 'ed-edd-n-eddy-s1e1', title: 'Ed, Edd n Eddy', tmdbId: '606', season: 1, episode: 1 },
  { key: 'kick-buttowski-s1e1', title: 'Kick Buttowski', tmdbId: '17572', season: 1, episode: 1 },
];

const PROVIDERS = [
  { id: 'lamda', route: VIDNEST_PROVIDER_ROUTES.lamda.tv },
  { id: 'prime', route: VIDNEST_PROVIDER_ROUTES.prime.tv },
  { id: 'moviebox', route: VIDNEST_PROVIDER_ROUTES.moviebox.tv },
  { id: 'videasy', route: VIDNEST_PROVIDER_ROUTES.videasy.tv },
  { id: 'zeta', route: VIDNEST_PROVIDER_ROUTES.zeta.tv },
  { id: 'catflix', route: VIDNEST_PROVIDER_ROUTES.catflix.tv },
] as const;
const APPROVED_FALLBACK_PROVIDER_IDS = new Set(['moviebox', 'videasy', 'zeta', 'catflix']);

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
  return [
    payload?.url,
    ...(Array.isArray(payload?.all_urls) ? payload.all_urls : []),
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
      return language === 'english' && type === 'mp4' && sourceUrl.hostname === MOVIEBOX_MEDIA_HOST;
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
    if (provider.id !== 'moviebox' && provider.id !== 'videasy') {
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

async function probe(provider: typeof PROVIDERS[number], canary: Canary, origin: string, policy: ProviderPolicy) {
  if (!isProviderEnabled(policy, provider.id)) {
    return {
      id: provider.id,
      route: provider.route,
      ok: false,
      status: 503,
      elapsedMs: 0,
      detail: 'disabled by runtime policy',
      rateLimited: false,
      circuitOpen: false,
      disabled: true,
    };
  }

  const path = `tv/${canary.tmdbId}/${canary.season}/${canary.episode}`;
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
          route: provider.route,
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
    route: provider.route,
    ok: false,
    status: lastStatus,
    elapsedMs: Date.now() - startedAt,
    detail: attempts > 1 ? `${lastDetail} after ${attempts} attempts` : lastDetail,
    rateLimited,
    circuitOpen,
    disabled: false,
  };
}

export const onRequest = async ({ request, env }: ProviderHealthContext): Promise<Response> => {
  const url = new URL(request.url);
  const isManualRefresh = url.searchParams.has('refresh');
  const requestedKey = url.searchParams.get('canary')?.toLowerCase();
  const rotationIndex = Math.floor(Date.now() / ROTATION_MS) % CANARIES.length;
  const canary = CANARIES.find(candidate => candidate.key === requestedKey) || CANARIES[rotationIndex];
  const cacheKey = `canary:${canary.key}`;
  const policy = await readProviderPolicy(env);
  const cached = await readEdgeJson<Record<string, any>>('provider-health', cacheKey);
  // A manual refresh bypasses browser/CDN response caching. The internal edge
  // probe cache still applies, so one viewer action cannot amplify upstream.
  const healthHeaders = {
    'cache-control': isManualRefresh ? 'no-store' : 'public, max-age=15, stale-while-revalidate=45',
  };
  if (cached) {
    return json(cached, responseStatus(cached), {
      ...healthHeaders,
      'x-viewmaxxing-health-cache': 'hit',
    });
  }

  const [providers, userTelemetry] = await Promise.all([
    Promise.all(PROVIDERS.map(provider => probe(provider, canary, url.origin, policy))),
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
  const directProviderIncident = rateLimitedProviders >= 2 || approvedFallbackProviders.some(provider => provider.circuitOpen);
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
  const alertLevel = healthy
    ? 'none'
    : providerNetworkIncident || allPlaybackProvidersDisabled ? 'page' : 'observe';
  const approvedProviders = providers.filter(provider => provider.ok).map(provider => provider.id);

  const health = {
    service: 'viewmaxxing',
    status,
    alertLevel,
    checkedAt: new Date().toISOString(),
    canary: {
      key: canary.key,
      title: canary.title,
      season: canary.season,
      episode: canary.episode,
    },
    legacyStatus,
    approvedFallback: fallback?.id || null,
    routeCoverage: {
      approved: approvedProviders.length,
      total: providers.length,
      providers: approvedProviders,
    },
    policy: {
      version: policy.version,
      disabledProviders: policy.disabledProviders,
      updatedAt: policy.updatedAt,
    },
    userTelemetry,
    incident: {
      scope: providerNetworkIncident ? 'provider-network' : healthy ? 'none' : 'canary',
      reason: incidentReason,
      retryAfterSeconds: directProviderIncident ? 20 : null,
    },
    providers,
    nextRotationInMs: ROTATION_MS - (Date.now() % ROTATION_MS),
  };

  await writeEdgeJson('provider-health', cacheKey, health, HEALTH_CACHE_TTL_MS);
  return json(health, responseStatus(health), healthHeaders);
};
