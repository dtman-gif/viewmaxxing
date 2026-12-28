import { readEdgeJson, writeEdgeJson } from '../../_shared/edgeCache';
import {
  ANIME_MEDIA_HOST,
  ANIME_PROXY_HOST,
  decodeFlixHqWorkerSource,
  filterSafeProviderHeaders,
  isAnimeMediaHost,
  isApprovedMediaHost,
  isDirectMediaHost,
  isFlixHqSegmentWorkerTarget,
  isFlixHqWorkerMediaHost,
  isHlsMediaHost,
  LEGACY_ANIME_MEDIA_HOST,
  MEDIA_PROXY_HOST,
  normalizeVodHlsPlaylist,
} from '../../_shared/mediaRelayPolicy';
import {
  APPROVED_PROVIDER_IDS,
  isProviderEnabled,
  readProviderPolicy,
  type ProviderPolicy,
  type ProviderRuntimeEnv,
} from '../../_shared/providerPolicy';
import {
  VIDNEST_MOVIE_TV_PROVIDER_IDS,
  VIDNEST_PROVIDER_ROUTES,
} from '../../_shared/vidnestProviderRoutes';
import { decryptVidNestPayload, withStreamNonce } from '../../_shared/vidnestCrypto';

type PagesRequestContext = {
  request: Request;
  env: ProviderRuntimeEnv;
  params: Record<string, string | string[]>;
};

// VidNest moved the live resolver edge from new.vidnest.fun to promox.vidnest.fun.
// Keep this shared base aligned with the first-party player bundle so every
// movie/TV provider lane and the independent anime fallback can recover from
// the same upstream migration without changing the safety gates below.
const UPSTREAM_BASE = 'https://promox.vidnest.fun';
const PROVIDER_IDS = APPROVED_PROVIDER_IDS;
const PROVIDER_MARKER_TTL_MS = 45_000;
const GLOBAL_CIRCUIT_TTL_MS = 20_000;
const CIRCUIT_FALLBACK_PROVIDERS = new Set([...VIDNEST_MOVIE_TV_PROVIDER_IDS, 'hianime']);
const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';
const MEGAVID_SOURCE_BASE = 'https://megavid.buzz/mal';
const MEGAVID_SOURCE_HOSTS = new Set(['megavid.buzz', 'cp.megavid.buzz', 'megavid.se']);
const GOGO_ANIME_ID_TTL_MS = 24 * 60 * 60 * 1000;
const GOGO_ANIME_SOURCE_TTL_MS = 5 * 60 * 1000;
// Source-verified AniList -> MAL bridge mappings for anime titles when
// upstream GogoAnime / MegaVid routes are requested.
const GOGO_MAL_ID_OVERRIDES: Record<string, number> = {
  '1362': 1362,    // Street Fighter II: The Animated Movie
  '146066': 51180, // Classroom of the Elite 3rd Season
  '180745': 59708, // Classroom of the Elite 4th Season
  '176496': 58567, // Solo Leveling S2
  '21355': 31240,  // Re:Zero S1
  '108632': 39587, // Re:Zero S2 Part 1
  '119661': 42203, // Re:Zero S2 Part 2
  '163134': 54857, // Re:Zero S3
  '163581': 54857, // Re:Zero S3 legacy alias
  '189046': 61316, // Re:Zero S4
  '171018': 57334, // Dandadan S1
  '185660': 60543, // Dandadan S2
  '11061': 11061,  // Hunter x Hunter
  '20613': 22199,  // Akame ga Kill
  '101348': 37521, // Vinland Saga S1
  '136430': 49387, // Vinland Saga S2
  '137822': 49596, // Blue Lock S1
  '163146': 54865, // Blue Lock S2
  '16498': 16498,  // Attack on Titan S1
  '20958': 25777,  // Attack on Titan S2
  '99147': 35760,  // Attack on Titan S3 Part 1
  '104578': 38524, // Attack on Titan S3 Part 2
  '110277': 40028, // Attack on Titan Final Season Part 1
  '131681': 48583, // Attack on Titan Final Season Part 2
  '146065': 51535, // Attack on Titan Final Season Part 3
  '145139': 51019, // Demon Slayer S3
  '166240': 55701, // Demon Slayer S4
  '129874': 47778, // Demon Slayer S2 Part 1
  '142329': 49776, // Demon Slayer S2 Part 2
  '101922': 38000, // Demon Slayer S1
  '19603': 22297,  // Fate/stay night UBW S1
  '20792': 28701,  // Fate/stay night UBW S2
  '10087': 10087,  // Fate/Zero
  '127230': 44511, // Chainsaw Man
  '154587': 52991, // Frieren
  '151807': 52299, // Solo Leveling S1
  '169755': 56784, // Bleach TYBW Part 3
  '170083': 56931, // Dragon Ball Daima
  '153288': 52588, // Kaiju No. 8
  '178754': 59177, // Kaiju No. 8 Season 2
  '173780': 57907, // The Rising of the Shield Hero Season 4
  '177709': 58567, // Sakamoto Days
  '178025': 58569, // Gachiakuta
  '97940': 34572,  // Black Clover S1-S4
  '195604': 61967, // Black Clover S5 (2026 continuation)
  '20': 20,        // Naruto
  '1735': 1735,    // Naruto Shippuden
  '21': 21,        // One Piece
  '1535': 1535,    // Death Note
  '113415': 40748, // Jujutsu Kaisen S1
  '145064': 51009, // Jujutsu Kaisen S2
  '140960': 50265, // Spy x Family S1
  '20605': 22319,  // Tokyo Ghoul S1
  '1': 1,          // Cowboy Bebop
  '5114': 5114,    // Fullmetal Alchemist: Brotherhood
  '10620': 10620,  // Future Diary (Mirai Nikki)
  '21175': 30694,  // Dragon Ball Super
  '21087': 30276,  // One Punch Man S1
  '21459': 31964,  // My Hero Academia S1
  '177474': 58811, // Tougen Anki S1
  '204650': 63181, // Tougen Anki S2 (future airing episodes)
};
const GOGO_SOURCE_HEADERS = {
  Accept: '*/*',
  Origin: 'https://megavid.buzz',
  Referer: 'https://megavid.buzz/',
  'User-Agent': 'Mozilla/5.0',
};
const ANIME_SOURCE_HEADERS = {
  Accept: '*/*',
  Origin: 'https://megaplay.buzz',
  Referer: 'https://megaplay.buzz/',
  'User-Agent': 'Mozilla/5.0',
};

function normalizeAnimePayload(payload: any): any {
  if (!payload || typeof payload !== 'object') return payload;
  const sourceKeys = ['sources', 'multiSrc'].filter(key => Array.isArray(payload[key]));
  if (!sourceKeys.length) return payload;

  return sourceKeys.reduce((next, key) => ({
    ...next,
    [key]: payload[key].map((source: any) => {
      if (!source || typeof source !== 'object' || (!source.file && !source.url)) return source;
      const existingHeaders = source.headers && typeof source.headers === 'object'
        ? source.headers
        : null;
      const headers = existingHeaders && Object.keys(existingHeaders).length > 0
        ? existingHeaders
        : source.referer
          ? { ...ANIME_SOURCE_HEADERS, Referer: source.referer }
          : ANIME_SOURCE_HEADERS;
      return { ...source, headers };
    }),
  }), payload);
}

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

type PlaybackChapter = { title: string; start: number; end: number };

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
  chapters: PlaybackChapter[];
};

function normalizePlaybackChapters(value: unknown): PlaybackChapter[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((chapter: any) => {
      const title = typeof chapter?.title === 'string' ? chapter.title.trim().slice(0, 80) : '';
      const start = Number(chapter?.start);
      const end = Number(chapter?.end);
      return { title, start, end };
    })
    .filter(chapter => chapter.title
      && Number.isFinite(chapter.start)
      && Number.isFinite(chapter.end)
      && chapter.start >= 0
      && chapter.end > chapter.start)
    .slice(0, 20);
}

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
      && (MEGAVID_SOURCE_HOSTS.has(url.hostname) || url.hostname.endsWith('.aniwatchtv.site') || url.hostname.endsWith('.megavid.se') || url.hostname.endsWith('.megavid.buzz'))
      && (url.pathname.includes('/hls/') || url.pathname.includes('/vid/') || url.pathname.includes('/uwu/'));
  } catch {
    return false;
  }
}

function isApprovedMegavidTrack(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && (MEGAVID_SOURCE_HOSTS.has(url.hostname) || url.hostname.endsWith('.broforgotsave.online') || url.hostname.endsWith('.krussdomi.com') || url.hostname.endsWith('.megavid.se') || url.hostname.endsWith('.megavid.buzz'))
      && (url.pathname.startsWith('/sub/') || url.pathname.includes('/subtitles/') || url.pathname.endsWith('.srt') || url.pathname.endsWith('.vtt') || url.pathname.endsWith('/asset.txt') || url.pathname.includes('/asset.txt'));
  } catch {
    return false;
  }
}

function isMegavidMediaSourceHostname(hostname: string): boolean {
  return MEGAVID_SOURCE_HOSTS.has(hostname)
    || hostname.endsWith('.aniwatchtv.site')
    || hostname.endsWith('.megavid.se')
    || hostname.endsWith('.megavid.buzz');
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
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const proxyUrl = makeMegacloudProxyUrl(source, GOGO_SOURCE_HEADERS);
    const response = await fetch(proxyUrl, {
      cache: 'no-store',
      headers: { Accept: 'application/vnd.apple.mpegurl,application/x-mpegURL,*/*' },
      signal: controller.signal,
    });
    if (!response.ok) return false;
    const text = await response.text();
    return text.trimStart().startsWith('#EXTM3U') && !text.includes('/forbidden');
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

async function resolveGogoAnime(
  anilistId: string,
  episode: string,
  audio: 'dub' | 'sub',
  forceRefresh = false,
): Promise<GogoAnimePayload | null> {
  const sourceKey = `v6:${anilistId}:${episode}:${audio}`;
  const cachedSource = await readEdgeJson<GogoAnimePayload>('gogo-anime', sourceKey);
  if (
    !forceRefresh
    &&
    cachedSource?.provider === 'gogoanime'
    && cachedSource.sources?.[0]?.file
    && cachedSource.sources[0]?.headers?.Origin === 'https://megavid.buzz'
  ) return cachedSource;

  let malId = GOGO_MAL_ID_OVERRIDES[anilistId]
    ?? await readEdgeJson<number>('gogo-anime', `mal:${anilistId}`);
  if (typeof malId !== 'number' || !Number.isInteger(malId) || malId <= 0) {
    try {
      const anilist = await fetchJsonValue(ANILIST_GRAPHQL_URL, {
        method: 'POST',
        headers: { Accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({
          query: 'query($id:Int!){Media(id:$id,type:ANIME){idMal}}',
          variables: { id: Number(anilistId) },
        }),
      }, 8000);
      const resolvedMalId = Number(anilist?.data?.Media?.idMal);
      if (Number.isInteger(resolvedMalId) && resolvedMalId > 0) {
        malId = resolvedMalId;
        await writeEdgeJson('gogo-anime', `mal:${anilistId}`, malId, GOGO_ANIME_ID_TTL_MS);
      }
    } catch {
      // Anilist GraphQL request failed or was blocked by edge security
    }
  }
  if (typeof malId !== 'number' || !Number.isInteger(malId) || malId <= 0) return null;

  const megavidUrl = `${MEGAVID_SOURCE_BASE}/${malId}/${episode}/${audio}/source`;
  const providerBackedSource = `${megavidUrl}?provider=1`;
  const providerBackedSourceAlt = `${megavidUrl}?provider=2`;
  // A runtime refresh is only useful if it leaves the failed edge. The default
  // response normally lands on MegaVid's s-*.megavid.se edge; the bounded
  // provider=1 response is a separate megavid.buzz HLS edge that we admit with
  // the same playlist/segment probe. provider=2 is a second provider-backed
  // signed candidate, not an arbitrary hostname guess; it is admitted only if
  // its own HLS probe succeeds. Keep the default first for cold starts, but
  // make recovery prefer the provider-backed candidates instead of returning
  // a fresh signed URL from the same rate-limited failure domain.
  const sourceCandidates = forceRefresh
    ? [providerBackedSource, providerBackedSourceAlt, megavidUrl]
    : [
      megavidUrl,
      providerBackedSource,
      providerBackedSourceAlt,
    ];
  const playableCandidates: Array<{ source: string; payload: any }> = [];
  const seenSourceUrls = new Set<string>();
  let chapterMetadata: PlaybackChapter[] = [];
  for (const sourceUrl of sourceCandidates) {
    const candidate = await fetchJsonValue(
      sourceUrl,
      { headers: { Accept: 'application/json', Referer: 'https://megavid.buzz/', 'User-Agent': 'Mozilla/5.0' } },
      9000,
    );
    if (!candidate || candidate.status !== 'ok' || !isApprovedMegavidSource(candidate.source)) continue;
    const candidateChapters = normalizePlaybackChapters(candidate.chapters);
    if (candidateChapters.length > 0) {
      chapterMetadata = chapterMetadata.concat(candidateChapters);
    }
    if (
      !seenSourceUrls.has(candidate.source)
      && await isMegavidSourcePlayable(candidate.source)
    ) {
      seenSourceUrls.add(candidate.source);
      playableCandidates.push({ source: candidate.source, payload: candidate });
    }
    // Keep the response bounded. The app can walk these already-probed
    // same-language routes before asking the provider for another refresh.
    if (playableCandidates.length >= 3) break;
  }
  if (playableCandidates.length === 0) return null;
  const sourcePayload = playableCandidates[0].payload;

  const tracks = Array.isArray(sourcePayload.tracks)
    ? sourcePayload.tracks
      .filter((track: any) => isApprovedMegavidTrack(track?.file))
      .map((track: any) => ({
        file: makeMegacloudProxyUrl(track.file, GOGO_SOURCE_HEADERS),
        label: typeof track.label === 'string' ? track.label : 'English',
        kind: typeof track.kind === 'string' ? track.kind : 'subtitles',
      }))
    : [];
  const chapters = normalizePlaybackChapters(sourcePayload.chapters)
    .concat(chapterMetadata)
    .filter((chapter, index, all) => all.findIndex(item => item.title === chapter.title
      && item.start === chapter.start
      && item.end === chapter.end) === index)
    .slice(0, 20);
  const payload: GogoAnimePayload = {
    provider: 'gogoanime',
    sources: playableCandidates.map(({ source }, index) => ({
      file: makeMegacloudProxyUrl(source, GOGO_SOURCE_HEADERS),
      type: 'hls' as const,
      label: `${audio === 'dub' ? 'MegaVid · English Dub' : 'MegaVid · Japanese / Subtitles'}${index === 0 ? '' : ` · Backup edge ${index + 1}`}`,
      language: audio === 'dub' ? 'English' as const : 'Japanese' as const,
      headers: GOGO_SOURCE_HEADERS,
    })),
    tracks,
    chapters,
  };
  await writeEdgeJson('gogo-anime', sourceKey, payload, GOGO_ANIME_SOURCE_TTL_MS);
  return payload;
}

type CircuitState = { until: number };

type CircuitScope = 'movie' | 'tv' | 'anime';

function scopedCircuitKey(scope: CircuitScope, suffix: string): string {
  return `${scope}:${suffix}`;
}

async function readScopedCircuit(scope: CircuitScope): Promise<number | null> {
  const state = await readEdgeJson<CircuitState>('provider-circuit', scopedCircuitKey(scope, 'global'));
  return state && Number.isFinite(state.until) && state.until > Date.now() ? state.until : null;
}

async function noteProviderIncident(provider: string, scope: CircuitScope): Promise<number | null> {
  const now = Date.now();
  await writeEdgeJson<CircuitState>('provider-circuit', scopedCircuitKey(scope, `provider:${provider}`), {
    until: now + PROVIDER_MARKER_TTL_MS,
  }, PROVIDER_MARKER_TTL_MS);

  // Two independent providers reporting a transient incident is the useful
  // signal here: routes of the same media kind share the VidNest edge, so
  // continuing to fan out that kind would amplify the same upstream or
  // IP-level failure. Movie, TV, and anime are intentionally isolated: a
  // failing background TV probe must not suppress a healthy movie canary.
  const markers = await Promise.all(PROVIDER_IDS.map(id =>
    readEdgeJson<CircuitState>('provider-circuit', scopedCircuitKey(scope, `provider:${id}`)),
  ));
  const blockedProviders = markers.filter(state => state && state.until > now).length;
  if (blockedProviders < 2) return null;

  const until = now + GLOBAL_CIRCUIT_TTL_MS;
  await writeEdgeJson<CircuitState>('provider-circuit', scopedCircuitKey(scope, 'global'), { until }, GLOBAL_CIRCUIT_TTL_MS);
  return until;
}

async function noteProviderRateLimit(provider: string, scope: CircuitScope): Promise<number | null> {
  return noteProviderIncident(provider, scope);
}

async function allowCircuitFallbackProbe(provider: string, scope: CircuitScope): Promise<boolean> {
  if (!CIRCUIT_FALLBACK_PROVIDERS.has(provider)) return false;
  const key = scopedCircuitKey(scope, `fallback-probe:${provider}`);
  if (await readEdgeJson<boolean>('provider-circuit', key)) return false;
  await writeEdgeJson('provider-circuit', key, true, GLOBAL_CIRCUIT_TTL_MS);
  return true;
}

// Keep the direct recovery lane independent from the normal circuit probe.
// It is still one probe per provider/media scope per global TTL, so `direct=1`
// cannot become an unbounded circuit bypass. All route and media allowlists
// remain in force below.
async function allowDirectFallbackProbe(provider: string, scope: CircuitScope): Promise<boolean> {
  if (!CIRCUIT_FALLBACK_PROVIDERS.has(provider)) return false;
  const key = scopedCircuitKey(scope, `direct-fallback-probe:${provider}`);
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

function providerPlaybackPausedResponse(
  policy: ProviderPolicy,
  options: { directFallbackAllowed?: boolean } = {},
): Response {
  const retryAfter = policy.expiresAt
    ? Math.max(1, Math.ceil((policy.expiresAt - Date.now()) / 1000))
    : 30;
  return json({
    error: policy.reason || 'New playback is temporarily unavailable while approved provider routes recover.',
    code: 'provider_playback_paused',
    retryAfterSeconds: retryAfter,
    ...(options.directFallbackAllowed ? { directFallbackAllowed: true } : {}),
  }, 503, {
    'retry-after': String(retryAfter),
    'x-viewmaxxing-provider-state': 'paused',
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

  const isFlixHqOuterWorker = isFlixHqWorkerMediaHost(sourceUrl.hostname);
  const isFlixHqSegmentWorker = isFlixHqSegmentWorkerTarget(sourceUrl);
  const decodedFlixSource = isFlixHqOuterWorker
    ? decodeFlixHqWorkerSource(sourceUrl)
    : null;
  const isProviderProxy = sourceUrl.hostname === MEDIA_PROXY_HOST
    || sourceUrl.hostname === ANIME_PROXY_HOST
    || isFlixHqOuterWorker
    || isFlixHqSegmentWorker;
  const isKnownMediaHost = isApprovedMediaHost(sourceUrl.hostname);
  const isAnimeSource = isAnimeMediaHost(sourceUrl.hostname);
  const isMegavidSource = isMegavidMediaSourceHostname(sourceUrl.hostname);
  // Dragonbyte is a current title-bound anime CDN. It serves the signed HLS
  // playlist correctly when its provider headers reach the CDN directly, but
  // the legacy anime proxy returns 502 for this host family. Keep the host
  // allow-list above as the admission boundary and bypass only that proxy.
  const useAnimeProxy = isAnimeSource
    && !isMegavidSource
    && !sourceUrl.hostname.endsWith('.dragonbyte.cc');
  const isDirectSource = isDirectMediaHost(sourceUrl.hostname);
  const isHlsSource = isHlsMediaHost(sourceUrl.hostname);
  if (!isProviderProxy && !isKnownMediaHost && !isAnimeSource && !isDirectSource && !isHlsSource) {
    return json({ error: 'Stream source is not on the approved media relay.' }, 403);
  }

  let providerHeaders: Record<string, string> = {};
  try {
    const parsed = JSON.parse(url.searchParams.get('headers') || '{}');
    if (parsed && typeof parsed === 'object') {
      providerHeaders = filterSafeProviderHeaders(parsed);
    }
  } catch {
    return json({ error: 'Invalid stream request.' }, 400);
  }

  if (decodedFlixSource) {
    providerHeaders = { ...providerHeaders, ...decodedFlixSource.headers };
  }
  let upstreamUrl = decodedFlixSource?.url || sourceUrl.toString();
  if (isMegavidSource) {
    // HLS rewrites can expose a MegaVid segment URL after the first playlist
    // request. Keep that second hop on the same approved media proxy and
    // restore MegaVid's signed request headers; the generic anime proxy uses
    // a title-page referrer and returns 403 for some Japanese/audio segments.
    const proxyParams = new URLSearchParams({
      url: sourceUrl.toString(),
      headers: JSON.stringify(GOGO_SOURCE_HEADERS),
    });
    upstreamUrl = `https://${MEDIA_PROXY_HOST}/ts-proxy?${proxyParams.toString()}`;
  } else if (isKnownMediaHost) {
    const proxyParams = new URLSearchParams({
      url: upstreamUrl,
      headers: JSON.stringify(providerHeaders),
    });
    upstreamUrl = `https://${MEDIA_PROXY_HOST}/proxy?${proxyParams.toString()}`;
  } else if (useAnimeProxy) {
    const animeRef = providerHeaders.Referer || 'https://play.echovideo.ru/';
    const proxyParams = new URLSearchParams({
      url: upstreamUrl,
      ref: animeRef,
    });
    upstreamUrl = `https://${ANIME_PROXY_HOST}/fetch?${proxyParams.toString()}`;
  }

  // HLS playlists commonly use relative child-playlist and segment paths. A
  // provider proxy changes the outer URL, but it does not change the source
  // URL those relative paths belong to. Preserve that source as the base so a
  // successful manifest response cannot turn into a dead native player.
  const playlistBaseUrl = (() => {
    if (decodedFlixSource || isFlixHqSegmentWorker) return upstreamUrl;
    if (!isProviderProxy) return sourceUrl.toString();
    try {
      return new URL(upstreamUrl).searchParams.get('url') || upstreamUrl;
    } catch {
      return upstreamUrl;
    }
  })();

  try {
    // A provider-proxy URL already carries the upstream Origin/Referer/User-Agent
    // inside its signed query string. Forwarding those headers again changes the
    // proxy response from an HLS manifest into a bare nested URL for some routes.
    // Keep the outer request's Accept/Range headers, but let the proxy own its
    // provider headers.
    const forwardProviderHeaders = !isProviderProxy || !!decodedFlixSource || isFlixHqSegmentWorker;
    const upstreamHeaders: Record<string, string> = {
      Accept: request.headers.get('accept') || (forwardProviderHeaders ? providerHeaders.Accept : '*/*'),
    };
    const range = request.headers.get('range');
    if (range) upstreamHeaders.Range = range;
    if (forwardProviderHeaders) {
      if (providerHeaders.Referer) upstreamHeaders.Referer = providerHeaders.Referer;
      if (providerHeaders.Origin) upstreamHeaders.Origin = providerHeaders.Origin;
      if (providerHeaders['User-Agent']) upstreamHeaders['User-Agent'] = providerHeaders['User-Agent'];
    }
    const upstream = await fetch(upstreamUrl, {
      // Signed media URLs and short-lived provider responses must not be
      // served from a stale Cloudflare cache entry.
      cache: 'no-store',
      headers: upstreamHeaders,
    });
    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    const bytes = await upstream.arrayBuffer();
    const byteView = new Uint8Array(bytes);
    let payloadBytes: ArrayBuffer = bytes;
    let normalizedContentType = contentType;
    const isFmp4 = byteView.length >= 8 && (() => {
      const b = new TextDecoder().decode(byteView.slice(4, 8));
      return b === 'styp' || b === 'ftyp' || b === 'moof' || b === 'sidx';
    })();
    if (isFmp4) {
      normalizedContentType = 'video/mp4';
    } else if (byteView[0] === 0x47) {
      normalizedContentType = 'video/mp2t';
    } else {
      // Some anime CDN hosts disguise MPEG-TS segments with a dummy image/PNG header.
      // Search for the MPEG-TS sync sequence (0x47 spaced by 188 bytes) in the header.
      const searchLimit = Math.min(byteView.length - 376, 512);
      for (let offset = 1; offset < searchLimit; offset++) {
        if (byteView[offset] === 0x47 && byteView[offset + 188] === 0x47 && byteView[offset + 376] === 0x47) {
          payloadBytes = bytes.slice(offset);
          normalizedContentType = 'video/mp2t';
          break;
        }
      }
    }
    const bodyPrefix = new TextDecoder().decode(bytes.slice(0, 6));
    const decodedPrefix = new TextDecoder().decode(bytes.slice(0, 256));
    const isHlsPlaylist = decodedPrefix.replace(/^\uFEFF/, '').trimStart().startsWith('#EXTM3U');
    if (contentType.toLowerCase().includes('mpegurl') && !isHlsPlaylist
      && normalizedContentType === contentType) {
      // A few MegaVid audio chunks inherit the playlist content type even
      // though the body is binary media. Never feed those bytes back through
      // the HLS manifest rewriter.
      normalizedContentType = 'application/octet-stream';
    }
    const headers = relayHeaders();
    headers.set('content-type', normalizedContentType);
    for (const header of ['content-range', 'content-disposition', 'accept-ranges', 'etag', 'last-modified']) {
      const value = upstream.headers.get(header);
      if (value) headers.set(header, value);
    }

    if (isHlsPlaylist) {
      const playlist = normalizeVodHlsPlaylist(new TextDecoder().decode(bytes));
      const rewritten = playlist.split(/\r?\n/).map(line => {
        const trimmed = line.trim();
        const rewrite = (value: string) => {
          const upstreamUrlObject = new URL(upstreamUrl);
          const absolute = new URL(value, playlistBaseUrl).toString();
          let parsedAbsoluteHost = '';
          try {
            parsedAbsoluteHost = new URL(absolute).hostname;
          } catch {}
          const isDirectCdn = parsedAbsoluteHost.endsWith('.tiktokcdn.com');
          const animeRef = providerHeaders.Referer || 'https://play.echovideo.ru/';
          const relaySource = (upstreamUrlObject.hostname === ANIME_PROXY_HOST && !isDirectCdn)
            ? `https://${ANIME_PROXY_HOST}/fetch?${new URLSearchParams({
              url: absolute,
              ref: animeRef,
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
      headers.set('content-length', String(new TextEncoder().encode(rewritten).byteLength));
      return new Response(rewritten, { status: upstream.status, headers });
    }

    headers.set('content-length', String(payloadBytes.byteLength));
    if (bodyPrefix === 'WEBVTT') headers.set('content-type', 'text/vtt');
    return new Response(payloadBytes, { status: upstream.status, headers });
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
  const forceAnimeRefresh = url.searchParams.get('refresh') === '1';
  const parts = routeParts(params.path);
  const isAnimeRoute = parts[0] === 'anime';
  // The browser uses this bounded recovery lane when the normal resolver is
  // paused by a shared provider incident. It stays on this same-origin worker
  // so browser CORS cannot turn an otherwise recoverable provider response
  // into a false network failure. Provider policy, the scoped circuit, the
  // approved route map, and downstream native media admission remain active.
  const isDirectFallback = url.searchParams.get('direct') === '1';
  const circuitScope: CircuitScope = isAnimeRoute
    ? 'anime'
    : parts[0] === 'tv'
      ? 'tv'
      : 'movie';
  if (parts[0] === 'stream' && parts.length === 1) return relayStream(request, url);

  const provider = url.searchParams.get('server')?.toLowerCase()
    || (isAnimeRoute ? 'hianime' : 'lamda');
  let upstreamPath = '';
  const movieTvProviders = VIDNEST_MOVIE_TV_PROVIDER_IDS;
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
      anitaku: `hianime/anime/${parts[1]}/${parts[2]}/${parts[3]}/hd-1`,
      hianime: `hianime/anime/${parts[1]}/${parts[2]}/${parts[3]}/hd-2`,
    };
    upstreamPath = animeProviderPaths[provider as typeof animeProviders[number]];
  } else {
    return json({ error: 'Unsupported direct playback route.' }, 404);
  }

  const policyProvider = isAnimeRoute ? 'hianime' : provider;
  const policy = await readProviderPolicy(env);
  if (policy.playbackMode === 'browse-only') {
    return providerPlaybackPausedResponse(policy);
  }

  if (!isProviderEnabled(policy, policyProvider)) {
    return json({
      error: 'This provider is temporarily disabled while its route is reviewed.',
      code: 'provider_disabled',
    }, 503, {
      'x-viewmaxxing-provider-state': 'disabled',
    });
  }

  // The GogoAnime/MegaVid resolver is an independently verified source path;
  // it does not use the shared VidNest resolver/egress edge below. Try it
  // before the page-level shared-upstream gate so an anime title can still
  // play during a VidNest incident without reopening the failed routes.
  if (isAnimeRoute && provider === 'gogoanime') {
    const fallback = await resolveGogoAnime(parts[1], parts[2], parts[3] as 'dub' | 'sub', forceAnimeRefresh);
    if (fallback) {
      return json(fallback, 200, { 'x-viewmaxxing-anime-fallback': 'gogoanime' });
    }
    return json({ error: 'No verified GogoAnime source is available for this episode.' }, 404);
  }

  // The health worker writes a short-lived page-level gate when every
  // approved movie/TV route is down. Apply that gate here as a second
  // containment boundary for those media lanes in case a browser has a
  // stale pulse or calls the relay directly. Anime has its own provider
  // ladder and scoped circuit; applying a movie/TV canary failure to it
  // would disable an unprobed lane and prevent its independent fallback
  // from being tried. The explicit remote browse-only policy above remains
  // global, and the already-started /stream relay remains above this check
  // so a working title is not interrupted merely because the next probe is
  // unhealthy.
  const incidentGate = await readEdgeJson<Record<string, any>>('provider-health-gate', 'provider-network');
  const incidentGateActive = incidentGate?.status === 'down'
    && incidentGate?.alertLevel === 'page'
    && Number(incidentGate.routeCoverage?.approved) === 0;
  if (incidentGateActive && !isAnimeRoute && !isDirectFallback) {
    const gateRetrySeconds = Number(incidentGate.incident?.retryAfterSeconds);
    const gateSeconds = Number.isFinite(gateRetrySeconds) && gateRetrySeconds > 0
      ? gateRetrySeconds
      : Math.ceil(GLOBAL_CIRCUIT_TTL_MS / 1000);
    return providerPlaybackPausedResponse({
      ...policy,
      playbackMode: 'browse-only',
      reason: 'New playback is temporarily unavailable while approved provider routes recover.',
      expiresAt: Date.now() + Math.max(GLOBAL_CIRCUIT_TTL_MS, gateSeconds * 1000),
    }, { directFallbackAllowed: true });
  }
  const circuitUntil = await readScopedCircuit(circuitScope);
  const circuitProbeAllowed = circuitUntil
    ? (isDirectFallback
      ? await allowDirectFallbackProbe(policyProvider, circuitScope)
      : await allowCircuitFallbackProbe(policyProvider, circuitScope))
    : false;
  if (circuitUntil && !circuitProbeAllowed) {
    if (isAnimeRoute) {
      const fallback = await resolveGogoAnime(parts[1], parts[2], parts[3] as 'dub' | 'sub', forceAnimeRefresh);
      if (fallback) {
        return json(fallback, 200, { 'x-viewmaxxing-anime-fallback': 'gogoanime' });
      }
    }
    return providerCircuitResponse(circuitUntil);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const upstreamTarget = withStreamNonce(`${UPSTREAM_BASE}/${upstreamPath}`);
    const upstreamUrl = new URL(upstreamTarget);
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
      ? await noteProviderIncident(policyProvider, circuitScope)
      : null;

    if (isAnimeRoute && upstream.status >= 400) {
      const fallback = await resolveGogoAnime(parts[1], parts[2], parts[3] as 'dub' | 'sub', forceAnimeRefresh);
      if (fallback) {
        return json(fallback, 200, { 'x-viewmaxxing-anime-fallback': 'gogoanime' });
      }
    }

    if (upstream.status === 403 || upstream.status === 429) {
      const circuit = await noteProviderRateLimit(policyProvider, circuitScope);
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

    if (upstream.ok) {
      try {
        const rawBody = await upstream.json();
        const payload = await decryptVidNestPayload(rawBody);
        return json(isAnimeRoute ? normalizeAnimePayload(payload) : payload, upstream.status);
      } catch {
        // Fall through to raw stream if not JSON
      }
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        'content-type': upstream.headers.get('content-type') || 'application/json',
        'cache-control': 'no-store',
        ...(isTransientFailure ? { 'x-viewmaxxing-provider-state': 'transient-failure' } : {}),
      },
    });
  } catch (error) {
    const circuit = await noteProviderIncident(policyProvider, circuitScope);
    if (circuit) return providerCircuitResponse(circuit);
    return json({ error: error instanceof Error && error.name === 'AbortError' ? 'Provider resolver timed out.' : 'Provider resolver is unavailable.' }, 504, {
      'x-viewmaxxing-provider-state': 'transient-failure',
    });
  } finally {
    clearTimeout(timeout);
  }
};
