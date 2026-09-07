import { readEdgeJson, writeEdgeJson } from '../../_shared/edgeCache';
import { APPROVED_PROVIDER_IDS, isProviderEnabled, readProviderPolicy, type ProviderRuntimeEnv } from '../../_shared/providerPolicy';
import { VIDNEST_PROVIDER_ROUTES } from '../../_shared/vidnestProviderRoutes';

type PagesRequestContext = {
  request: Request;
  env: ProviderRuntimeEnv;
  params: Record<string, string | string[]>;
};

const UPSTREAM_BASE = 'https://new.vidnest.fun';
const PROVIDER_IDS = APPROVED_PROVIDER_IDS;
const PROVIDER_MARKER_TTL_MS = 45_000;
const GLOBAL_CIRCUIT_TTL_MS = 20_000;
const CIRCUIT_FALLBACK_PROVIDERS = new Set(['moviebox', 'videasy', 'zeta', 'catflix', 'hianime']);
const MEDIA_PROXY_HOST = 'megacloud.animanga.fun';
const ANIME_PROXY_HOST = 'upcloud.animanga.fun';
const ANIME_MEDIA_HOST = 'cdn.watching.onl';
const LEGACY_ANIME_MEDIA_HOST = 'cdn.kryntal.top';
const ANIME_MEDIA_HOSTS = [
  ANIME_MEDIA_HOST,
  'cdn.imgnex.top',
  'megap.shiora.top',
  'megap.shiora.site',
  'megap.akirax.buzz',
];
const APPROVED_MEDIA_HOSTS = ['i-arch-400.rasta428jem.com'];
const DIRECT_MEDIA_HOSTS = ['bcdn.hakunaymatata.com'];
const HLS_MEDIA_HOSTS = [
  'tiktoks.animanga.fun',
  'authenticbrandbuilders.site',
  'streamvaultsrc.click',
  'cdn6.streamraiwind.stream',
];
const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';
const MEGAVID_SOURCE_BASE = 'https://megavid.buzz/mal';
const MEGAVID_SOURCE_HOSTS = new Set(['megavid.buzz', 'cp.megavid.buzz']);
const GOGO_ANIME_ID_TTL_MS = 24 * 60 * 60 * 1000;
const GOGO_ANIME_SOURCE_TTL_MS = 5 * 60 * 1000;
// GogoAnimeBy currently publishes Re:ZERO Season 3 under MAL 54857, while
// AniList intermittently returns no idMal for the same season. Keep this
// narrow, source-verified mapping as a repair path; it is not a title search
// or a general-purpose ID guesser.
const GOGO_MAL_ID_OVERRIDES: Record<string, number> = {
  '176496': 58567,
  '163581': 54857,
};
const GOGO_SOURCE_HEADERS = {
  Accept: '*/*',
  Referer: 'https://megavid.buzz/',
  'User-Agent': 'Mozilla/5.0',
};

function json(body: Record<string, unknown>, status: number, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

type GogoAnimePayload = {
  provider: 'gogoanime';
  sources: Array<{
    file: string;
    type: 'hls';
    label: string;
    language: 'English' | 'Japanese';
    headers: Record<string, string>;
  }>;
  tracks: Array<{ file: string; label: string; kind: string }>;
};

async function fetchJsonValue(url: string, init: RequestInit, timeoutMs: number): Promise<any | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, cache: 'no-store', signal: controller.signal });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function isApprovedMegavidSource(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && MEGAVID_SOURCE_HOSTS.has(url.hostname)
      && (url.pathname.includes('/hls/') || url.pathname.includes('/vid/'));
  } catch {
    return false;
  }
}

function isApprovedMegavidTrack(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && MEGAVID_SOURCE_HOSTS.has(url.hostname)
      && url.pathname.startsWith('/sub/');
  } catch {
    return false;
  }
}

function makeMegacloudProxyUrl(source: string, headers: Record<string, string>): string {
  const params = new URLSearchParams({
    url: source,
    headers: JSON.stringify(headers),
  });
  return `https://${MEDIA_PROXY_HOST}/proxy?${params.toString()}`;
}

async function isMegavidSourcePlayable(source: string): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(makeMegacloudProxyUrl(source, GOGO_SOURCE_HEADERS), {
      cache: 'no-store',
      headers: { Accept: 'application/vnd.apple.mpegurl,application/x-mpegURL,*/*' },
      signal: controller.signal,
    });
    if (!response.ok) return false;
    return (await response.text()).trimStart().startsWith('#EXTM3U');
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

async function resolveGogoAnime(anilistId: string, episode: string, audio: 'dub' | 'sub'): Promise<GogoAnimePayload | null> {
  const sourceKey = `${anilistId}:${episode}:${audio}`;
  const cachedSource = await readEdgeJson<GogoAnimePayload>('gogo-anime', sourceKey);
  if (cachedSource?.provider === 'gogoanime' && cachedSource.sources?.[0]?.file) return cachedSource;

  let malId = GOGO_MAL_ID_OVERRIDES[anilistId]
    ?? await readEdgeJson<number>('gogo-anime', `mal:${anilistId}`);
  if (typeof malId !== 'number' || !Number.isInteger(malId) || malId <= 0) {
    const anilist = await fetchJsonValue(ANILIST_GRAPHQL_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({
        query: 'query($id:Int!){Media(id:$id,type:ANIME){idMal}}',
        variables: { id: Number(anilistId) },
      }),
    }, 8000);
    const resolvedMalId = Number(anilist?.data?.Media?.idMal);
    if (!Number.isInteger(resolvedMalId) || resolvedMalId <= 0) return null;
    malId = resolvedMalId;
    await writeEdgeJson('gogo-anime', `mal:${anilistId}`, malId, GOGO_ANIME_ID_TTL_MS);
  }
  if (typeof malId !== 'number' || !Number.isInteger(malId) || malId <= 0) return null;

  const sourcePayload = await fetchJsonValue(
    `${MEGAVID_SOURCE_BASE}/${malId}/${episode}/${audio}/source`,
    { headers: { Accept: 'application/json', Referer: 'https://megavid.buzz/', 'User-Agent': 'Mozilla/5.0' } },
    9000,
  );
  if (sourcePayload?.status !== 'ok'
    || !isApprovedMegavidSource(sourcePayload.source)
    || !(await isMegavidSourcePlayable(sourcePayload.source))) return null;

  const tracks = Array.isArray(sourcePayload.tracks)
    ? sourcePayload.tracks
      .filter((track: any) => isApprovedMegavidTrack(track?.file))
      .map((track: any) => ({
        file: makeMegacloudProxyUrl(track.file, GOGO_SOURCE_HEADERS),
        label: typeof track.label === 'string' ? track.label : 'English',
        kind: typeof track.kind === 'string' ? track.kind : 'subtitles',
      }))
    : [];
  const payload: GogoAnimePayload = {
    provider: 'gogoanime',
    sources: [{
      file: makeMegacloudProxyUrl(sourcePayload.source, GOGO_SOURCE_HEADERS),
      type: 'hls',
      label: audio === 'dub' ? 'MegaVid · English Dub' : 'MegaVid · Japanese / Subtitles',
      language: audio === 'dub' ? 'English' : 'Japanese',
      headers: GOGO_SOURCE_HEADERS,
    }],
    tracks,
  };
  await writeEdgeJson('gogo-anime', sourceKey, payload, GOGO_ANIME_SOURCE_TTL_MS);
  return payload;
}

type CircuitState = { until: number };

async function readGlobalCircuit(): Promise<number | null> {
  const state = await readEdgeJson<CircuitState>('provider-circuit', 'global');
  return state && Number.isFinite(state.until) && state.until > Date.now() ? state.until : null;
}

async function noteProviderIncident(provider: string): Promise<number | null> {
  const now = Date.now();
  await writeEdgeJson<CircuitState>('provider-circuit', `provider:${provider}`, {
    until: now + PROVIDER_MARKER_TTL_MS,
  }, PROVIDER_MARKER_TTL_MS);

  // Two independent provider paths reporting a transient incident is the
  // useful signal here: the routes share the VidNest edge, so continuing to
  // fan out requests would amplify the same upstream or IP-level failure.
  const markers = await Promise.all(PROVIDER_IDS.map(id =>
    readEdgeJson<CircuitState>('provider-circuit', `provider:${id}`),
  ));
  const blockedProviders = markers.filter(state => state && state.until > now).length;
  if (blockedProviders < 2) return null;

  const until = now + GLOBAL_CIRCUIT_TTL_MS;
  await writeEdgeJson<CircuitState>('provider-circuit', 'global', { until }, GLOBAL_CIRCUIT_TTL_MS);
  return until;
}

async function noteProviderRateLimit(provider: string): Promise<number | null> {
  return noteProviderIncident(provider);
}

async function allowCircuitFallbackProbe(provider: string): Promise<boolean> {
  if (!CIRCUIT_FALLBACK_PROVIDERS.has(provider)) return false;
  const key = `fallback-probe:${provider}`;
  if (await readEdgeJson<boolean>('provider-circuit', key)) return false;
  await writeEdgeJson('provider-circuit', key, true, GLOBAL_CIRCUIT_TTL_MS);
  return true;
}

function retryAfterSeconds(until: number): number {
  return Math.max(1, Math.ceil((until - Date.now()) / 1000));
}

function providerCircuitResponse(until: number): Response {
  const retryAfter = retryAfterSeconds(until);
  return json({
    error: 'Provider network is cooling down after repeated upstream failures or rate limits.',
    code: 'provider_circuit_open',
    retryAfterSeconds: retryAfter,
  }, 503, {
    'retry-after': String(retryAfter),
    'x-viewmaxxing-provider-state': 'circuit-open',
  });
}

function routeParts(value: string | string[] | undefined): string[] {
  return (Array.isArray(value) ? value.join('/') : value || '')
    .split('/')
    .filter(Boolean);
}

function relayHeaders(): Headers {
  const headers = new Headers({
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'Content-Length, Content-Range, Content-Disposition, Accept-Ranges',
  });
  return headers;
}

async function relayStream(request: Request, url: URL): Promise<Response> {
  const source = url.searchParams.get('source');
  if (!source) return json({ error: 'Missing stream source.' }, 400);

  let sourceUrl: URL;
  try {
    sourceUrl = new URL(source);
  } catch {
    return json({ error: 'Invalid stream source.' }, 400);
  }

  // Hianime/MegaPlay currently signs anime playlists on this legacy host,
  // while the same path is served by the current CDN alias. Rewrite only the
  // exact anime path; the relay must not become a broad hostname proxy.
  if (sourceUrl.hostname === LEGACY_ANIME_MEDIA_HOST
    && sourceUrl.pathname.startsWith('/anime/')) {
    sourceUrl.hostname = ANIME_MEDIA_HOST;
  }

  const isProviderProxy = sourceUrl.hostname === MEDIA_PROXY_HOST
    || sourceUrl.hostname === ANIME_PROXY_HOST;
  const isKnownMediaHost = APPROVED_MEDIA_HOSTS.includes(sourceUrl.hostname)
    || sourceUrl.hostname.endsWith('.rasta428jem.com');
  const isAnimeMediaHost = ANIME_MEDIA_HOSTS.includes(sourceUrl.hostname);
  const isDirectMediaHost = DIRECT_MEDIA_HOSTS.includes(sourceUrl.hostname);
  const isHlsMediaHost = HLS_MEDIA_HOSTS.includes(sourceUrl.hostname);
  if (!isProviderProxy && !isKnownMediaHost && !isAnimeMediaHost && !isDirectMediaHost && !isHlsMediaHost) {
    return json({ error: 'Stream source is not on the approved media relay.' }, 403);
  }

  let providerHeaders: Record<string, string> = {};
  try {
    const parsed = JSON.parse(url.searchParams.get('headers') || '{}');
    if (parsed && typeof parsed === 'object') {
      providerHeaders = Object.fromEntries(
        Object.entries(parsed).filter(([key, value]) => typeof key === 'string' && typeof value === 'string'),
      ) as Record<string, string>;
    }
  } catch {
    return json({ error: 'Invalid stream request.' }, 400);
  }

  let upstreamUrl = sourceUrl.toString();
  if (isKnownMediaHost) {
    const proxyParams = new URLSearchParams({
      url: upstreamUrl,
      headers: JSON.stringify(providerHeaders),
    });
    upstreamUrl = `https://${MEDIA_PROXY_HOST}/proxy?${proxyParams.toString()}`;
  } else if (isAnimeMediaHost) {
    const proxyParams = new URLSearchParams({
      url: upstreamUrl,
      ref: 'https://megaplay.buzz/',
    });
    upstreamUrl = `https://${ANIME_PROXY_HOST}/fetch?${proxyParams.toString()}`;
  }

  try {
    const upstreamHeaders: Record<string, string> = {
      Accept: request.headers.get('accept') || providerHeaders.Accept || '*/*',
    };
    const range = request.headers.get('range');
    if (range) upstreamHeaders.Range = range;
    if (providerHeaders.Referer) upstreamHeaders.Referer = providerHeaders.Referer;
    if (providerHeaders.Origin) upstreamHeaders.Origin = providerHeaders.Origin;
    if (providerHeaders['User-Agent']) upstreamHeaders['User-Agent'] = providerHeaders['User-Agent'];
    const upstream = await fetch(upstreamUrl, {
      // Signed media URLs and short-lived provider responses must not be
      // served from a stale Cloudflare cache entry.
      cache: 'no-store',
      headers: upstreamHeaders,
    });
    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    const bytes = await upstream.arrayBuffer();
    const byteView = new Uint8Array(bytes);
    const normalizedContentType = byteView[0] === 0x47 ? 'video/mp2t' : contentType;
    const bodyPrefix = new TextDecoder().decode(bytes.slice(0, 6));
    const headers = relayHeaders();
    headers.set('content-type', normalizedContentType);
    for (const header of ['content-length', 'content-range', 'content-disposition', 'accept-ranges', 'etag', 'last-modified']) {
      const value = upstream.headers.get(header);
      if (value) headers.set(header, value);
    }

    if (normalizedContentType.includes('mpegurl') || new TextDecoder().decode(bytes.slice(0, 7)) === '#EXTM3U') {
      const playlist = new TextDecoder().decode(bytes);
      const rewritten = playlist.split(/\r?\n/).map(line => {
        const trimmed = line.trim();
        const rewrite = (value: string) => {
          const upstreamUrlObject = new URL(upstreamUrl);
          const baseSource = upstreamUrlObject.hostname === ANIME_PROXY_HOST
            ? upstreamUrlObject.searchParams.get('url') || upstreamUrl
            : upstreamUrl;
          const absolute = new URL(value, baseSource).toString();
          const relaySource = upstreamUrlObject.hostname === ANIME_PROXY_HOST
            ? `https://${ANIME_PROXY_HOST}/fetch?${new URLSearchParams({
              url: absolute,
              ref: 'https://megaplay.buzz/',
            }).toString()}`
            : absolute;
          const relayParams = new URLSearchParams({
            source: relaySource,
            headers: JSON.stringify(providerHeaders),
          });
          return `/api/vidnest/stream?${relayParams.toString()}`;
        };
        if (trimmed && !trimmed.startsWith('#')) return rewrite(trimmed);
        return line.replace(/URI="([^"]+)"/g, (_match, value) => `URI="${rewrite(value)}"`);
      }).join('\n');
      headers.set('content-type', 'application/vnd.apple.mpegurl');
      return new Response(rewritten, { status: upstream.status, headers });
    }

    if (bodyPrefix === 'WEBVTT') headers.set('content-type', 'text/vtt');
    return new Response(bytes, { status: upstream.status, headers });
  } catch {
    return json({ error: 'Stream relay is unavailable.' }, 504);
  }
}

export const onRequest = async ({ request, env, params }: PagesRequestContext): Promise<Response> => {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, OPTIONS',
        'access-control-allow-headers': 'Range, Content-Type',
      },
    });
  }
  if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);

  const url = new URL(request.url);
  const parts = routeParts(params.path);
  const isAnimeRoute = parts[0] === 'anime';
  if (parts[0] === 'stream' && parts.length === 1) return relayStream(request, url);

  const provider = url.searchParams.get('server')?.toLowerCase()
    || (isAnimeRoute ? 'hianime' : 'lamda');
  let upstreamPath = '';
  const movieTvProviders = ['lamda', 'prime', 'moviebox', 'videasy', 'zeta', 'catflix'] as const;
  const animeProviders = ['gogoanime', 'aniwave', 'megaplay', 'anitaku', 'hianime'] as const;

  if (isAnimeRoute
    ? !animeProviders.includes(provider as typeof animeProviders[number])
    : !movieTvProviders.includes(provider as typeof movieTvProviders[number])) {
    return json({ error: 'This provider is not enabled for popup-free playback.' }, 404);
  }

  const route = isAnimeRoute
    ? null
    : VIDNEST_PROVIDER_ROUTES[provider as keyof typeof VIDNEST_PROVIDER_ROUTES];

  if (parts[0] === 'movie' && /^\d+$/.test(parts[1] || '') && parts.length === 2) {
    upstreamPath = `${route!.movie}/movie/${parts[1]}`;
  } else if (
    parts[0] === 'tv'
    && /^\d+$/.test(parts[1] || '')
    && /^\d+$/.test(parts[2] || '')
    && /^\d+$/.test(parts[3] || '')
    && parts.length === 4
  ) {
    upstreamPath = `${route!.tv}/tv/${parts[1]}/${parts[2]}/${parts[3]}`;
  } else if (
    parts[0] === 'anime'
    && /^\d+$/.test(parts[1] || '')
    && /^\d+$/.test(parts[2] || '')
    && (parts[3] === 'dub' || parts[3] === 'sub')
    && parts.length === 4
  ) {
    const animeProviderPaths: Record<typeof animeProviders[number], string> = {
      gogoanime: '',
      aniwave: `aniwave_hls/${parts[1]}/${parts[2]}/${parts[3]}`,
      megaplay: `animehub/${parts[1]}/${parts[2]}/${parts[3]}`,
      anitaku: `hianime/anime/${parts[1]}/${parts[2]}/${parts[3]}/hd-2`,
      hianime: `hianime/anime/${parts[1]}/${parts[2]}/${parts[3]}/hd-2`,
    };
    upstreamPath = animeProviderPaths[provider as typeof animeProviders[number]];
  } else {
    return json({ error: 'Unsupported direct playback route.' }, 404);
  }

  const policyProvider = isAnimeRoute ? 'hianime' : provider;
  const policy = await readProviderPolicy(env);
  if (!isProviderEnabled(policy, policyProvider)) {
    return json({
      error: 'This provider is temporarily disabled while its route is reviewed.',
      code: 'provider_disabled',
    }, 503, {
      'x-viewmaxxing-provider-state': 'disabled',
    });
  }

  if (isAnimeRoute && provider === 'gogoanime') {
    const fallback = await resolveGogoAnime(parts[1], parts[2], parts[3] as 'dub' | 'sub');
    if (fallback) {
      return json(fallback, 200, { 'x-viewmaxxing-anime-fallback': 'gogoanime' });
    }
    return json({ error: 'No verified GogoAnime source is available for this episode.' }, 404);
  }

  const circuitUntil = await readGlobalCircuit();
  if (circuitUntil && !(await allowCircuitFallbackProbe(policyProvider))) {
    if (isAnimeRoute) {
      const fallback = await resolveGogoAnime(parts[1], parts[2], parts[3] as 'dub' | 'sub');
      if (fallback) {
        return json(fallback, 200, { 'x-viewmaxxing-anime-fallback': 'gogoanime' });
      }
    }
    return providerCircuitResponse(circuitUntil);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const upstreamUrl = new URL(`${UPSTREAM_BASE}/${upstreamPath}`);
    const retry = url.searchParams.get('dt_retry');
    if (retry) upstreamUrl.searchParams.set('dt_retry', retry);
    const upstream = await fetch(upstreamUrl.toString(), {
      cache: 'no-store',
      headers: isAnimeRoute
        ? {
          Accept: 'application/json',
          Referer: 'https://megaplay.buzz/',
          Origin: 'https://megaplay.buzz',
          'User-Agent': 'Mozilla/5.0',
        }
        : {
          Accept: 'application/json',
          Referer: 'https://vidnest.fun/',
        },
      signal: controller.signal,
    });
    const isTransientFailure = upstream.status >= 500 && upstream.status <= 599;
    const transientCircuit = isTransientFailure
      ? await noteProviderIncident(policyProvider)
      : null;

    if (isAnimeRoute && upstream.status >= 400) {
      const fallback = await resolveGogoAnime(parts[1], parts[2], parts[3] as 'dub' | 'sub');
      if (fallback) {
        return json(fallback, 200, { 'x-viewmaxxing-anime-fallback': 'gogoanime' });
      }
    }

    if (upstream.status === 403 || upstream.status === 429) {
      const circuit = await noteProviderRateLimit(policyProvider);
      const retryAfter = circuit ? retryAfterSeconds(circuit) : Math.ceil(GLOBAL_CIRCUIT_TTL_MS / 1000);
      return json({
        error: 'Provider access is temporarily rate limited.',
        code: 'provider_rate_limited',
        retryAfterSeconds: retryAfter,
      }, upstream.status, {
        'retry-after': String(retryAfter),
        'x-viewmaxxing-provider-state': circuit ? 'circuit-open' : 'rate-limited',
      });
    }

    if (transientCircuit) return providerCircuitResponse(transientCircuit);

    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        'content-type': upstream.headers.get('content-type') || 'application/json',
        'cache-control': 'no-store',
        ...(isTransientFailure ? { 'x-viewmaxxing-provider-state': 'transient-failure' } : {}),
      },
    });
  } catch (error) {
    const circuit = await noteProviderIncident(policyProvider);
    if (circuit) return providerCircuitResponse(circuit);
    return json({ error: error instanceof Error && error.name === 'AbortError' ? 'Provider resolver timed out.' : 'Provider resolver is unavailable.' }, 504, {
      'x-viewmaxxing-provider-state': 'transient-failure',
    });
  } finally {
    clearTimeout(timeout);
  }
};
