import { readEdgeJson, writeEdgeJson } from '../../_shared/edgeCache';
import { APPROVED_PROVIDER_IDS, isProviderEnabled, readProviderPolicy, type ProviderRuntimeEnv } from '../../_shared/providerPolicy';

type PagesRequestContext = {
  request: Request;
  env: ProviderRuntimeEnv;
  params: Record<string, string | string[]>;
};

const UPSTREAM_BASE = 'https://new.vidnest.fun';
const PROVIDER_IDS = APPROVED_PROVIDER_IDS;
const PROVIDER_MARKER_TTL_MS = 45_000;
const GLOBAL_CIRCUIT_TTL_MS = 20_000;
const CIRCUIT_FALLBACK_PROVIDERS = new Set(['moviebox', 'videasy', 'zeta']);
const MEDIA_PROXY_HOST = 'megacloud.animanga.fun';
const ANIME_PROXY_HOST = 'upcloud.animanga.fun';
const ANIME_MEDIA_HOST = 'cdn.watching.onl';
const APPROVED_MEDIA_HOSTS = ['i-arch-400.rasta428jem.com'];
const DIRECT_MEDIA_HOSTS = ['bcdn.hakunaymatata.com'];
const HLS_MEDIA_HOSTS = ['tiktoks.animanga.fun', 'authenticbrandbuilders.site', 'streamvaultsrc.click'];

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

type CircuitState = { until: number };

async function readGlobalCircuit(): Promise<number | null> {
  const state = await readEdgeJson<CircuitState>('provider-circuit', 'global');
  return state && Number.isFinite(state.until) && state.until > Date.now() ? state.until : null;
}

async function noteProviderRateLimit(provider: string): Promise<number | null> {
  const now = Date.now();
  await writeEdgeJson<CircuitState>('provider-circuit', `provider:${provider}`, {
    until: now + PROVIDER_MARKER_TTL_MS,
  }, PROVIDER_MARKER_TTL_MS);

  // Two independent provider paths returning a forbidden response is the
  // useful signal here: all five paths share the VidNest edge, so continuing
  // to fan out requests would amplify the same IP-level block.
  const markers = await Promise.all(PROVIDER_IDS.map(id =>
    readEdgeJson<CircuitState>('provider-circuit', `provider:${id}`),
  ));
  const blockedProviders = markers.filter(state => state && state.until > now).length;
  if (blockedProviders < 2) return null;

  const until = now + GLOBAL_CIRCUIT_TTL_MS;
  await writeEdgeJson<CircuitState>('provider-circuit', 'global', { until }, GLOBAL_CIRCUIT_TTL_MS);
  return until;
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

function routeParts(value: string | string[] | undefined): string[] {
  return (Array.isArray(value) ? value.join('/') : value || '')
    .split('/')
    .filter(Boolean);
}

function relayHeaders(): Headers {
  const headers = new Headers({
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'Content-Length, Content-Range, Accept-Ranges',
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

  const isProviderProxy = sourceUrl.hostname === MEDIA_PROXY_HOST
    || sourceUrl.hostname === ANIME_PROXY_HOST;
  const isKnownMediaHost = APPROVED_MEDIA_HOSTS.includes(sourceUrl.hostname)
    || sourceUrl.hostname.endsWith('.rasta428jem.com');
  const isAnimeMediaHost = sourceUrl.hostname === ANIME_MEDIA_HOST;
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
      headers: upstreamHeaders,
    });
    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    const bytes = await upstream.arrayBuffer();
    const byteView = new Uint8Array(bytes);
    const normalizedContentType = byteView[0] === 0x47 ? 'video/mp2t' : contentType;
    const bodyPrefix = new TextDecoder().decode(bytes.slice(0, 6));
    const headers = relayHeaders();
    headers.set('content-type', normalizedContentType);
    for (const header of ['content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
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
  if (parts[0] === 'stream' && parts.length === 1) return relayStream(request, url);

  const provider = url.searchParams.get('server')?.toLowerCase() || 'lamda';
  let upstreamPath = '';

  if (!['lamda', 'prime', 'moviebox', 'videasy', 'zeta'].includes(provider) && parts[0] !== 'anime') {
    return json({ error: 'This provider is not enabled for popup-free playback.' }, 404);
  }

  const providerRoutes = {
    lamda: { movie: 'allmovies', tv: 'allmovies' },
    prime: { movie: 'hollymoviehd', tv: 'hollymoviehd' },
    moviebox: { movie: 'moviebox', tv: 'moviebox' },
    videasy: { movie: 'videasy', tv: 'videasy' },
    zeta: { movie: 'nextgencloudfabric', tv: 'nextgencloudfabric' },
  } as const;
  const route = providerRoutes[provider as keyof typeof providerRoutes];

  if (parts[0] === 'movie' && /^\d+$/.test(parts[1] || '') && parts.length === 2) {
    upstreamPath = `${route.movie}/movie/${parts[1]}`;
  } else if (
    parts[0] === 'tv'
    && /^\d+$/.test(parts[1] || '')
    && /^\d+$/.test(parts[2] || '')
    && /^\d+$/.test(parts[3] || '')
    && parts.length === 4
  ) {
    upstreamPath = `${route.tv}/tv/${parts[1]}/${parts[2]}/${parts[3]}`;
  } else if (
    parts[0] === 'anime'
    && /^\d+$/.test(parts[1] || '')
    && /^\d+$/.test(parts[2] || '')
    && (parts[3] === 'dub' || parts[3] === 'sub')
    && parts.length === 4
  ) {
    upstreamPath = `hianime/anime/${parts[1]}/${parts[2]}/${parts[3]}`;
  } else {
    return json({ error: 'Unsupported direct playback route.' }, 404);
  }

  const policyProvider = parts[0] === 'anime' ? 'hianime' : provider;
  const policy = await readProviderPolicy(env);
  if (!isProviderEnabled(policy, policyProvider)) {
    return json({
      error: 'This provider is temporarily disabled while its route is reviewed.',
      code: 'provider_disabled',
    }, 503, {
      'x-viewmaxxing-provider-state': 'disabled',
    });
  }

  const circuitUntil = await readGlobalCircuit();
  if (circuitUntil && !(await allowCircuitFallbackProbe(provider))) {
    const retryAfter = retryAfterSeconds(circuitUntil);
    return json({
      error: 'Provider network is cooling down after a rate-limit response.',
      code: 'provider_circuit_open',
      retryAfterSeconds: retryAfter,
    }, 503, {
      'retry-after': String(retryAfter),
      'x-viewmaxxing-provider-state': 'circuit-open',
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const upstreamUrl = new URL(`${UPSTREAM_BASE}/${upstreamPath}`);
    const retry = url.searchParams.get('dt_retry');
    if (retry) upstreamUrl.searchParams.set('dt_retry', retry);
    const upstream = await fetch(upstreamUrl.toString(), {
      headers: {
        Accept: 'application/json',
        Referer: 'https://vidnest.fun/',
      },
      signal: controller.signal,
    });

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

    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        'content-type': upstream.headers.get('content-type') || 'application/json',
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    return json({ error: error instanceof Error && error.name === 'AbortError' ? 'Provider resolver timed out.' : 'Provider resolver is unavailable.' }, 504);
  } finally {
    clearTimeout(timeout);
  }
};
