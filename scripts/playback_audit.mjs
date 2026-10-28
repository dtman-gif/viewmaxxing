import { build } from 'esbuild';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const repoRoot = path.resolve(import.meta.dirname, '..');
const execFileAsync = promisify(execFile);
const defaultOrigin = process.env.VIEWMAXXING_ORIGIN || 'https://view.maxxtopia.com';
const alphabet = 'RB0fpH8ZEyVLkv7c2i6MAJ5u3IKFDxlS1NTsnGaqmXYdUrtzjwObCgQP94hoeW+/=';
const unsafeMediaMarkers = /\b(?:cam|hdcam|camrip|telesync|telecine|hdts|tsrip|watermark|trailer|teaser|promo)\b/i;
const mediaProbeTimeoutMs = 9_000;
const routeTimeoutMs = 20_000;
const durationProbeTimeoutMs = 20_000;
const hlsCanaryMaxPlaylistDepth = 2;
const hlsCanaryReadBytes = 1024;
const hlsCanaryVariantSamples = 3;
const hlsCanarySegmentSamples = 2;
const movieBoxApprovedHosts = new Set(['bcdn.hakunaymatata.com', 'macdn.aoneroom.com']);
const ffprobeCommand = process.env.VIEWMAXXING_FFPROBE || (process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
const ANIME_PROVIDER_HEADERS = {
  'User-Agent': 'Mozilla/5.0',
  Accept: '*/*',
  Origin: 'https://megaplay.buzz',
  Referer: 'https://megaplay.buzz/',
};

function animeSourceHeaders(source) {
  const existingHeaders = source?.headers && typeof source.headers === 'object'
    ? source.headers
    : null;
  if (existingHeaders && Object.keys(existingHeaders).length > 0) return existingHeaders;
  return source?.referer
    ? { ...ANIME_PROVIDER_HEADERS, Referer: source.referer }
    : ANIME_PROVIDER_HEADERS;
}

function parseArgs(argv) {
  const options = {
    mode: 'full',
    origin: defaultOrigin,
    concurrency: 1,
    delayMs: 350,
    out: '',
    resume: '',
    filter: '',
    limit: 0,
    includeLive: true,
    allowBlocked: false,
    strict: false,
    failOnYearDrift: false,
    requireDuration: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === '--mode' && next) options.mode = next;
    else if (arg === '--origin' && next) options.origin = next;
    else if (arg === '--concurrency' && next) options.concurrency = Math.max(1, Math.min(6, Number(next) || 1));
    else if (arg === '--delay-ms' && next) options.delayMs = Math.max(0, Math.min(5000, Number(next) || 0));
    else if (arg === '--out' && next) options.out = next;
    else if (arg === '--resume' && next) options.resume = next;
    else if (arg === '--filter' && next) options.filter = next.trim();
    else if (arg === '--limit' && next) options.limit = Math.max(0, Number(next) || 0);
    else if (arg === '--no-live') options.includeLive = false;
    else if (arg === '--allow-blocked') options.allowBlocked = true;
    else if (arg === '--strict') options.strict = true;
    else if (arg === '--fail-on-year-drift') options.failOnYearDrift = true;
    else if (arg === '--require-duration') options.requireDuration = true;
  }
  if (!['full', 'edges'].includes(options.mode)) throw new Error(`Unsupported mode: ${options.mode}`);
  options.origin = options.origin.replace(/\/$/, '');
  return options;
}

const options = parseArgs(process.argv.slice(2));
const outputPath = options.out
  ? path.resolve(options.out)
  : path.join(repoRoot, '.audit-results', `playback-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);

function routeKind(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === 'vidnest.fun') {
      if (parsed.pathname.startsWith('/movie/')) return 'movie';
      if (parsed.pathname.startsWith('/tv/')) return 'tv';
      if (parsed.pathname.startsWith('/anime/') || parsed.pathname.startsWith('/animepahe/')) return 'anime';
    }
    if (parsed.hostname.endsWith('archive.org')) return 'archive';
  } catch {
    return null;
  }
  return null;
}

function parseRoute(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'vidnest.fun') return null;
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts[0] === 'movie' && /^\d+$/.test(parts[1] || '') && parts.length === 2) {
      return { kind: 'movie', id: parts[1], provider: parsed.searchParams.get('server')?.toLowerCase() || 'lamda' };
    }
    if (parts[0] === 'tv' && parts.length === 4 && parts.slice(1).every(part => /^\d+$/.test(part))) {
      return {
        kind: 'tv',
        id: parts[1],
        season: parts[2],
        episode: parts[3],
        provider: parsed.searchParams.get('server')?.toLowerCase() || 'lamda',
      };
    }
    if ((parts[0] === 'anime' || parts[0] === 'animepahe')
      && parts.length === 4
      && /^\d+$/.test(parts[1] || '')
      && /^\d+$/.test(parts[2] || '')
      && (parts[3] === 'dub' || parts[3] === 'sub')) {
      return { kind: 'anime', id: parts[1], episode: parts[2], audio: parts[3], provider: 'hianime' };
    }
  } catch {
    return null;
  }
  return null;
}

function decodeEnvelope(body) {
  if (!body || typeof body !== 'object' || !body.encrypted) return body;
  if (typeof body.data !== 'string' || body.data.length === 0) return null;
  const indexes = new Map([...alphabet].map((character, index) => [character, index]));
  const bytes = [];
  for (let offset = 0; offset < body.data.length; offset += 4) {
    const values = [...body.data.slice(offset, offset + 4).padEnd(4, '=')]
      .map(character => indexes.get(character) ?? 64);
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

function withTimeout(timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return { controller, stop: () => clearTimeout(timer) };
}

function sleep(timeoutMs) {
  return new Promise(resolve => setTimeout(resolve, timeoutMs));
}

const auditBackoff = { until: 0, promise: null };
const auditControl = { stop: false, reason: '' };

function noteAuditBackoff(timeoutMs) {
  auditBackoff.until = Math.max(auditBackoff.until, Date.now() + timeoutMs);
}

function stopAudit(reason) {
  auditControl.stop = true;
  auditControl.reason = reason;
}

async function waitForAuditBackoff() {
  while (auditBackoff.until > Date.now()) {
    if (!auditBackoff.promise) {
      const waitMs = auditBackoff.until - Date.now();
      auditBackoff.promise = sleep(waitMs).finally(() => {
        auditBackoff.promise = null;
      });
    }
    await auditBackoff.promise;
  }
}

async function fetchJson(url, timeoutMs = routeTimeoutMs) {
  const timeout = withTimeout(timeoutMs);
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: timeout.controller.signal,
    });
    const text = await response.text();
    let raw = null;
    try {
      raw = JSON.parse(text);
    } catch {
      raw = null;
    }
    const retryAfterSeconds = Number(response.headers.get('retry-after'));
    return {
      ok: response.ok,
      status: response.status,
      body: decodeEnvelope(raw),
      raw,
      retryAfterMs: Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? retryAfterSeconds * 1000
        : 0,
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      body: null,
      raw: null,
      retryAfterMs: 0,
      error: error instanceof Error && error.name === 'AbortError' ? 'timeout' : 'network',
    };
  } finally {
    timeout.stop();
  }
}

function normalizeIdentity(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function identityTokens(value) {
  return normalizeIdentity(value).split(' ').filter(token => token.length > 1 && !['the', 'a', 'an', 'series', 'show', 'animated', 'original'].includes(token));
}

function identityText(value) {
  if (!value || typeof value !== 'object') return '';
  return [value.title, value.name, value.label, value.filename, value.fileName, value.provider]
    .filter(part => typeof part === 'string')
    .join(' ');
}

function identityMatches(text, title) {
  const normalized = normalizeIdentity(text);
  const titleVariants = [
    title,
    String(title).replace(/\([^)]*\)/g, ' '),
    String(title).replace(/\b(?:animated|live action|series|show)\b/gi, ' '),
  ];
  return titleVariants.some(variant => {
    const tokens = identityTokens(variant);
    return tokens.length > 0 && tokens.every(token => normalized.includes(token));
  });
}

function hasIdentitySignal(value) {
  const text = identityText(value);
  const normalized = normalizeIdentity(text);
  return normalized.length > 0 && !/^(?:video|file|source|stream|english|english original|japanese|main|original|sub|dub|moviebox|hianime|gogoanime|lamda|prime|videasy|zeta|catflix|megavid|megacloud)(?: \d+)?$/.test(normalized);
}

function yearDriftWarnings(text, row) {
  const catalogYear = Number(row.year);
  if (!Number.isInteger(catalogYear) || catalogYear < 1800 || catalogYear > 2200) return [];
  const acceptedYears = new Set([
    catalogYear,
    ...(Array.isArray(row.providerYearAliases) ? row.providerYearAliases : [])
      .map(Number)
      .filter(year => Number.isInteger(year) && year >= 1800 && year <= 2200),
  ]);
  const providerYears = [...String(text || '').matchAll(/\b(?:18|19|20)\d{2}\b/g)]
    .map(match => Number(match[0]))
    .filter((year, index, values) => !acceptedYears.has(year) && values.indexOf(year) === index);
  return providerYears.map(year => `provider-year-${year}-catalog-year-${catalogYear}`);
}

function animeMetadataMatchesRoute(payload, route) {
  if (route.kind !== 'anime') return null;
  const metadata = payload?.metadata || payload?.meta || payload?.data?.metadata;
  if (!metadata || typeof metadata !== 'object') return null;
  const id = metadata.anilistId ?? metadata.anilist_id;
  const episode = metadata.episode ?? metadata.episodeNumber ?? metadata.episode_number;
  const audio = String(metadata.subOrDub ?? metadata.audio ?? '').toLowerCase();
  if (id !== undefined && String(id) !== route.id) return false;
  if (episode !== undefined && Number(episode) !== Number(route.episode)) return false;
  if (audio) {
    const isDub = audio === 'dub' || audio === 'english' || audio === 'en' || audio === 'main';
    const isSub = audio === 'sub' || audio === 'japanese' || audio === 'ja' || audio === 'original';
    if (route.audio === 'dub' && isSub) return false;
    if (route.audio === 'sub' && isDub) return false;
  }
  return true;
}

function providerOrder(route) {
  if (route.kind === 'anime') return ['gogoanime', 'aniwave', 'megaplay', 'anitaku', 'hianime'];
  if (route.provider === 'prime') return ['prime', 'videasy', 'zeta', 'catflix', 'lamda', 'moviebox'];
  if (route.provider === 'moviebox') return ['moviebox', 'videasy', 'zeta', 'catflix', 'prime', 'lamda'];
  if (route.provider === 'videasy') return ['videasy', 'zeta', 'catflix', 'prime', 'moviebox', 'lamda'];
  if (route.provider === 'zeta') return ['zeta', 'videasy', 'catflix', 'prime', 'moviebox', 'lamda'];
  if (route.provider === 'catflix') return ['catflix', 'videasy', 'zeta', 'prime', 'moviebox', 'lamda'];
  return ['videasy', 'zeta', 'catflix', 'prime', 'moviebox', 'lamda'];
}

function getProviderIdentityText(payload, candidate) {
  return `${identityText(payload)} ${identityText(candidate)}`.trim();
}

function candidateSources(payload, provider, audio) {
  if (!payload || typeof payload !== 'object') return [];
  if (provider === 'moviebox') {
    return (Array.isArray(payload.url) ? payload.url : [])
      .filter(source => String(source?.lang || '').toLowerCase() === 'english'
        && String(source?.type || '').toLowerCase() === 'mp4'
        && source?.link)
      .map(source => ({
        url: source.link,
        type: 'mp4',
        language: source.lang,
        headers: { 'User-Agent': 'Lavf/60.3.100' },
        label: source.name || source.lang,
        raw: source,
      }));
  }
  if (provider === 'videasy' || provider === 'zeta' || provider === 'catflix') {
    return [payload.url, ...(Array.isArray(payload.all_urls) ? payload.all_urls : [])]
      .filter((source, index, values) => typeof source === 'string' && values.indexOf(source) === index)
      .map(source => ({
        url: source,
        type: 'hls',
        language: 'English original',
        headers: payload.headers && typeof payload.headers === 'object' ? payload.headers : {},
        label: payload.label || '',
        raw: payload,
      }));
  }
  if (provider === 'gogoanime' || provider === 'aniwave' || provider === 'megaplay' || provider === 'anitaku' || provider === 'hianime') {
    const sources = Array.isArray(payload.sources)
      ? payload.sources
      : Array.isArray(payload.multiSrc) ? payload.multiSrc : [];
    return sources
      .filter(source => source?.file || source?.url)
      .filter(source => audio !== 'dub' || !source.language
        || /english|dub|main/i.test(String(source.language)))
      .map(source => ({
        url: source.file || source.url,
        type: source.type === 'mp4' ? 'mp4' : 'hls',
        language: source.language || (audio === 'dub' ? 'English' : 'Japanese'),
        headers: animeSourceHeaders(source),
        label: source.label || '',
        raw: source,
      }));
  }
  const streams = [
    ...(Array.isArray(payload.streams) ? payload.streams : []),
    ...(provider === 'prime' && Array.isArray(payload.sources) ? payload.sources : []),
  ];
  return streams
    .filter(source => source?.url || source?.file)
    .filter(source => {
      const language = String(source.language || '').toLowerCase();
      return language === 'english' || language === 'main' || language === 'original';
    })
    .map(source => ({
      url: source.url || source.file,
      type: source.type === 'mp4' ? 'mp4' : 'hls',
      language: source.language,
      headers: source.headers && typeof source.headers === 'object' ? source.headers : {},
      label: source.label || source.name || '',
      raw: source,
    }));
}

// MovieBox omits title text from its response, but this exact response shape
// is route-bound to the requested TMDB path. Keep the exception limited to an
// English MP4 on the same CDN hosts enforced by the app relay.
function hasRouteBoundMovieBoxIdentity(payload, provider, candidate) {
  if (provider !== 'moviebox' || String(payload?.provider || '').toLowerCase() !== 'moviebox') return false;
  if (String(candidate?.lang || '').toLowerCase() !== 'english'
    || String(candidate?.type || '').toLowerCase() !== 'mp4'
    || typeof candidate?.link !== 'string'
    || !Array.isArray(payload?.url)
    || !payload.url.some(source => source?.link === candidate.link)) {
    return false;
  }
  try {
    const source = new URL(candidate.link);
    return source.protocol === 'https:' && movieBoxApprovedHosts.has(source.hostname);
  } catch {
    return false;
  }
}

// Catflix currently omits title metadata. Keep this exception explicit for
// the one source admitted by the native canary; generic Catflix responses
// remain media-only and cannot enter the catalog as verified playback.
const routeBoundCatflixMovieSources = new Map([
  ['1339713', 's8-t25.97bf1.com'],
]);

function hasRouteBoundCatflixIdentity(payload, provider, route, row) {
  if (provider !== 'catflix' || route.kind !== 'movie' || route.id !== '1339713') return false;
  if (String(row.title || '').toLowerCase() !== 'obsession (2026)') return false;
  const expectedHost = routeBoundCatflixMovieSources.get(route.id);
  const sourceUrls = [
    payload?.url,
    ...(Array.isArray(payload?.all_urls) ? payload.all_urls : []),
  ].filter(value => typeof value === 'string');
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

function isSafeSource(candidate) {
  if (!candidate?.url || unsafeMediaMarkers.test(`${candidate.url} ${candidate.label || ''}`)) return false;
  try {
    return new URL(candidate.url).protocol === 'https:';
  } catch {
    return false;
  }
}

function minimumAuditDurationSeconds(row) {
  const expected = Number(row.expectedDurationSeconds);
  const hasExpected = Number.isFinite(expected) && expected > 0;
  const kindFloor = hasExpected && expected <= 900
    ? 8 * 60
    : row.kind === 'Movie'
      ? 45 * 60
      : row.kind === 'Anime'
        ? 18 * 60
        : 20 * 60;
  const estimateFloor = hasExpected ? expected * 0.85 : 0;
  return Math.ceil(Math.max(kindFloor, estimateFloor));
}

async function probeMp4Duration(requestUrl, candidate, row) {
  const headers = Object.entries(candidate?.headers || {})
    .filter(([name, value]) => name.toLowerCase() !== 'user-agent' && typeof value === 'string' && value.length > 0)
    .map(([name, value]) => `${name}: ${value}`)
    .join('\r\n');
  const userAgent = typeof candidate?.headers?.['User-Agent'] === 'string'
    ? candidate.headers['User-Agent']
    : 'Lavf/60.3.100';
  const args = [
    '-v', 'error',
    '-rw_timeout', String(durationProbeTimeoutMs * 1000),
    '-user_agent', userAgent,
  ];
  if (headers) args.push('-headers', `${headers}\r\n`);
  args.push('-show_entries', 'format=duration', '-of', 'json', requestUrl);

  try {
    const result = await execFileAsync(ffprobeCommand, args, {
      windowsHide: true,
      timeout: durationProbeTimeoutMs,
      maxBuffer: 64 * 1024,
    });
    let parsed;
    try {
      parsed = JSON.parse(result.stdout);
    } catch {
      parsed = null;
    }
    const durationSeconds = Number(parsed?.format?.duration);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      return { ok: false, transient: false, reason: 'media-duration-unverified' };
    }
    const minimumDurationSeconds = minimumAuditDurationSeconds(row);
    if (durationSeconds < minimumDurationSeconds) {
      return {
        ok: false,
        transient: false,
        reason: 'media-duration-too-short',
        durationSeconds,
        minimumDurationSeconds,
      };
    }
    return { ok: true, durationSeconds, minimumDurationSeconds, durationProbe: 'ffprobe' };
  } catch (error) {
    return {
      ok: false,
      transient: false,
      reason: error?.code === 'ENOENT' ? 'duration-probe-unavailable' : 'media-duration-probe-failed',
    };
  }
}

function providerProxySource(source, headers) {
  const parsed = new URL(source);
  if (parsed.hostname === 'megacloud.animanga.fun' || parsed.hostname === 'upcloud.animanga.fun') return source;
  const params = new URLSearchParams({ url: source, headers: JSON.stringify(headers || {}) });
  return `https://megacloud.animanga.fun/proxy?${params.toString()}`;
}

async function probeMedia(origin, candidate, provider, row) {
  if (!isSafeSource(candidate)) return { ok: false, reason: 'unsafe-or-invalid-source' };
  let source = candidate.url;
  const animeProviders = new Set(['gogoanime', 'aniwave', 'megaplay', 'anitaku', 'hianime']);
  const useSiteRelay = provider !== 'archive';
  try {
    if (useSiteRelay && provider !== 'videasy' && provider !== 'moviebox' && !animeProviders.has(provider)) {
      source = providerProxySource(source, candidate.headers);
    }
  } catch {
    return { ok: false, reason: 'source-proxy-build-failed' };
  }

  const requestUrl = useSiteRelay
    ? (() => {
      const relay = new URL(`${origin}/api/vidnest/stream`);
      relay.searchParams.set('source', source);
      relay.searchParams.set('headers', JSON.stringify(candidate.headers || {}));
      return relay;
    })()
    : source;
  const timeout = withTimeout(mediaProbeTimeoutMs);
  try {
    const response = await fetch(requestUrl, {
      cache: 'no-store',
      headers: {
        Accept: candidate.type === 'mp4' ? 'video/mp4,*/*' : 'application/vnd.apple.mpegurl,*/*',
        Range: 'bytes=0-1023',
      },
      signal: timeout.controller.signal,
    });
    if (!response.ok) {
      const transient = response.status === 408 || response.status === 429 || response.status >= 500;
      if (transient) noteAuditBackoff(response.status === 429 ? 20_000 : 1_500);
      return { ok: false, transient, reason: `media-http-${response.status}` };
    }
    if (candidate.type === 'hls') {
      const manifest = await response.text();
      if (!manifest.trimStart().startsWith('#EXTM3U') || unsafeMediaMarkers.test(manifest)) {
        return { ok: false, transient: false, reason: 'invalid-hls-manifest' };
      }
      const canary = await probeHlsCanary(
        manifest,
        requestUrl.toString(),
        timeout.controller.signal,
        options.requireDuration ? minimumAuditDurationSeconds(row) : 0,
      );
      return canary
        ? { ok: true, kind: 'hls', canary: canary === requestUrl.toString() ? 'segments' : 'pinned-variant', playbackUrl: canary }
        : { ok: false, transient: true, reason: 'hls-admission-failed' };
    }
    const reader = response.body?.getReader();
    const firstChunk = reader ? await reader.read() : { value: new Uint8Array() };
    if (reader) await reader.cancel();
    const contentType = response.headers.get('content-type') || '';
    const bytes = firstChunk.value || new Uint8Array();
    const hasMp4Signature = bytes.length >= 8 && new TextDecoder().decode(bytes.slice(4, 8)) === 'ftyp';
    if (response.status !== 200 && response.status !== 206) {
      return { ok: false, transient: false, reason: `media-http-${response.status}` };
    }
    const kind = hasMp4Signature || /video|octet-stream/i.test(contentType) ? 'mp4' : 'binary';
    if (options.requireDuration && kind === 'mp4') {
      const duration = await probeMp4Duration(requestUrl.toString(), candidate, row);
      if (!duration.ok) return duration;
      return { ok: true, kind, ...duration };
    }
    return response.status === 200 || response.status === 206
      ? { ok: true, kind }
      : { ok: false, transient: false, reason: `media-http-${response.status}` };
  } catch (error) {
    const transient = true;
    noteAuditBackoff(1_500);
    return { ok: false, transient, reason: error instanceof Error && error.name === 'AbortError' ? 'media-timeout' : 'media-network' };
  } finally {
    timeout.stop();
  }
}

function hlsMediaUris(manifest, limit) {
  return manifest
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0 && !line.startsWith('#'))
    .filter((line, index, values) => values.indexOf(line) === index)
    .slice(0, limit);
}

function isHlsPlaylistUrl(url) {
  try {
    return /\.m3u8(?:$|[?#])/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

function isHlsMasterPlaylist(manifest) {
  return /#EXT-X-STREAM-INF\b/i.test(manifest);
}

function getHlsPlaylistDurationSeconds(manifest) {
  return [...String(manifest).matchAll(/#EXTINF:([0-9]+(?:\.[0-9]+)?)/gi)]
    .reduce((total, match) => total + Number(match[1] || 0), 0);
}

function isPlayableMediaChunk(bytes, contentType) {
  if (!bytes.length) return false;
  const normalizedType = String(contentType || '').toLowerCase();
  if (/text\/|json|html|javascript|xml/.test(normalizedType)) return false;
  const prefix = new TextDecoder().decode(bytes.slice(0, 96)).trimStart().toLowerCase();
  if (
    prefix.startsWith('<')
    || prefix.startsWith('{')
    || prefix.startsWith('[')
    || /^(?:bad signature|forbidden|not found|error(?:\s|$))/.test(prefix)
  ) return false;
  const isTransportStream = bytes[0] === 0x47;
  const isFragmentedMp4 = bytes.length >= 8
    && new TextDecoder().decode(bytes.slice(4, 8)) === 'ftyp';
  return isTransportStream
    || isFragmentedMp4
    || /video|audio|octet-stream|mpeg|mp2t|mp4|aac|webm|binary/.test(normalizedType);
}

async function readMediaCanaryChunk(response) {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array(await response.arrayBuffer());
  try {
    const result = await reader.read();
    return result.value ? result.value.slice(0, hlsCanaryReadBytes) : new Uint8Array();
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function probeHlsMediaPlaylist(manifest, baseUrl, signal, minimumDurationSeconds) {
  const mediaUris = hlsMediaUris(manifest, hlsCanarySegmentSamples);
  if (mediaUris.length === 0) return null;
  if (minimumDurationSeconds > 0 && getHlsPlaylistDurationSeconds(manifest) < minimumDurationSeconds) return null;

  for (const mediaUri of mediaUris) {
    let mediaUrl;
    try {
      mediaUrl = new URL(mediaUri, baseUrl).toString();
    } catch {
      return null;
    }

    const response = await fetch(mediaUrl, {
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.apple.mpegurl,*/*',
        Range: `bytes=0-${hlsCanaryReadBytes - 1}`,
      },
      signal,
    });
    if (!response.ok) return null;
    const contentType = response.headers.get('content-type') || '';
    if (/mpegurl/i.test(contentType) || isHlsPlaylistUrl(mediaUrl)) return null;
    if (!isPlayableMediaChunk(await readMediaCanaryChunk(response), contentType)) return null;
  }
  return baseUrl;
}

async function probeHlsPlaylist(manifest, baseUrl, signal, depth, minimumDurationSeconds) {
  if (!isHlsMasterPlaylist(manifest)) {
    return probeHlsMediaPlaylist(manifest, baseUrl, signal, minimumDurationSeconds);
  }
  if (depth >= hlsCanaryMaxPlaylistDepth - 1) return null;

  const variantUris = hlsMediaUris(manifest, hlsCanaryVariantSamples);
  if (variantUris.length === 0) return null;
  for (const variantUri of variantUris) {
    let variantUrl;
    try {
      variantUrl = new URL(variantUri, baseUrl).toString();
    } catch {
      continue;
    }

    const response = await fetch(variantUrl, {
      cache: 'no-store',
      headers: { Accept: 'application/vnd.apple.mpegurl,*/*' },
      signal,
    });
    if (!response.ok) continue;
    const contentType = response.headers.get('content-type') || '';
    if (!/mpegurl/i.test(contentType) && !isHlsPlaylistUrl(variantUrl)) continue;
    const childManifest = await response.text();
    if (!childManifest.trimStart().startsWith('#EXTM3U') || unsafeMediaMarkers.test(childManifest)) continue;
    const playableUrl = await probeHlsPlaylist(
      childManifest,
      variantUrl,
      signal,
      depth + 1,
      minimumDurationSeconds,
    );
    if (playableUrl) return playableUrl;
  }
  return null;
}

async function probeHlsCanary(initialManifest, initialUrl, signal, minimumDurationSeconds = 0) {
  return probeHlsPlaylist(initialManifest, initialUrl, signal, 0, minimumDurationSeconds);
}

async function auditRow(row) {
  const startedAt = Date.now();
  if (row.status === 'excluded') return row;
  if (!row.route) return { ...row, status: 'failed', failure: 'missing-route', elapsedMs: Date.now() - startedAt };
  if (routeKind(row.route) === 'archive') {
    const candidate = { url: row.route, type: 'mp4', headers: {}, label: row.title };
    const probe = await probeMedia(row.origin, candidate, 'archive', row);
    return {
      ...row,
      status: probe.ok ? 'passed' : 'failed',
      provider: 'archive',
      media: probe,
      elapsedMs: Date.now() - startedAt,
      failure: probe.ok ? undefined : probe.reason,
    };
  }

  const parsed = parseRoute(row.route);
  if (!parsed) return { ...row, status: 'failed', failure: 'invalid-route', elapsedMs: Date.now() - startedAt };
  const providers = providerOrder(parsed);
  const attempts = [];
  let sawTransient = false;
  let sawHardFailure = false;
  let sawCandidate = false;
  let lastFailure = 'no-approved-source';
  let mediaOnlyResult = null;
  let yearDriftWarningsFound = [];

  for (const provider of providers) {
    await waitForAuditBackoff();
    const endpoint = new URL(`${row.origin}/api/vidnest${new URL(row.route).pathname}`);
    endpoint.searchParams.set('server', provider);
    const response = await fetchJson(endpoint, routeTimeoutMs);
    const code = response.body?.code || '';
    const detail = response.body?.error || response.error || `HTTP ${response.status ?? 'network'}`;
    const blocked = code === 'provider_rate_limited' || code === 'provider_circuit_open'
      || response.status === 429 || (response.status === 503 && /cooling|rate.?limit|temporarily disabled/i.test(String(detail)));
    const transient = blocked || response.status === 408 || (response.status >= 500 && response.status <= 599)
      || response.error === 'timeout' || response.error === 'network';
    attempts.push({ provider, status: response.status, code, detail: String(detail).slice(0, 180) });
    if (!response.ok || !response.body || response.body.error) {
      if (transient) sawTransient = true;
      lastFailure = blocked ? 'provider-blocked' : `provider-${response.status ?? 'network'}`;
      if (blocked && (response.status === 429 || response.status === 503 || code === 'provider_circuit_open')) {
        noteAuditBackoff(Math.max(response.retryAfterMs || 0, 20_000));
        // A circuit-open result blocks this provider, not every approved
        // fallback. Exhaust the bounded provider order before declaring the
        // title unavailable; otherwise a transient VidNest incident can hide
        // an independent MP4 route such as MovieBox.
        continue;
      }
      continue;
    }

    const candidates = candidateSources(response.body, provider, parsed.audio);
    if (candidates.length === 0) {
      lastFailure = 'empty-source-list';
      continue;
    }
    sawCandidate = true;
    const namedIdentity = candidates.find(candidate => hasIdentitySignal(candidate.raw));
    const identityCandidate = namedIdentity?.raw || candidates[0]?.raw;
    const payloadIdentity = getProviderIdentityText(response.body, namedIdentity?.raw);
    const identityAvailable = hasIdentitySignal(response.body) || Boolean(namedIdentity);
    const routeIdentity = animeMetadataMatchesRoute(response.body, parsed);
    // Anime endpoints are already keyed by the exact AniList ID/episode/audio
    // route. Provider labels are usually generic (for example "Japanese /
    // Subtitles"), so only explicit route metadata can verify anime identity;
    // missing metadata is reported as media-only instead of a false mismatch.
    const identityVerified = parsed.kind === 'anime'
      ? routeIdentity === true
      : routeIdentity === true
        || (routeIdentity === null && identityAvailable && identityMatches(payloadIdentity, row.title))
        || hasRouteBoundMovieBoxIdentity(response.body, provider, identityCandidate)
        || hasRouteBoundCatflixIdentity(response.body, provider, parsed, row);
    if (routeIdentity === false || (parsed.kind !== 'anime' && routeIdentity === null && identityAvailable && !identityVerified)) {
      lastFailure = 'identity-mismatch';
      continue;
    }

    for (const candidate of candidates) {
      const identityWarnings = yearDriftWarnings(
        `${payloadIdentity} ${identityText(candidate.raw)}`,
        row,
      );
      if (identityWarnings.length > 0) {
        yearDriftWarningsFound = [...new Set([...yearDriftWarningsFound, ...identityWarnings])];
        if (options.failOnYearDrift) {
          sawHardFailure = true;
          lastFailure = 'identity-year-drift';
          continue;
        }
      }
      const media = await probeMedia(row.origin, candidate, provider, row);
      if (!media.ok) {
        if (media.transient) sawTransient = true;
        else sawHardFailure = true;
        lastFailure = media.reason;
        continue;
      }
      const result = {
        ...row,
        status: identityVerified ? 'passed' : 'media-only',
        provider,
        attempts,
        sourceType: candidate.type,
        identity: identityVerified ? 'verified' : 'unavailable',
        media,
        elapsedMs: Date.now() - startedAt,
        ...(identityWarnings.length > 0 ? { identityWarnings } : {}),
      };
      if (identityVerified) return result;
      mediaOnlyResult = mediaOnlyResult || result;
    }
  }

  if (mediaOnlyResult && !sawTransient && !sawHardFailure) return mediaOnlyResult;
  const blockedByTransient = sawTransient && !sawHardFailure;
  if (blockedByTransient) stopAudit(lastFailure === 'provider-blocked' ? 'provider-transient' : 'media-transient');
  return {
    ...row,
    status: blockedByTransient ? 'blocked' : 'failed',
    failure: blockedByTransient ? 'provider-blocked' : lastFailure,
    attempts,
    elapsedMs: Date.now() - startedAt,
    ...(yearDriftWarningsFound.length > 0 ? { identityWarnings: yearDriftWarningsFound } : {}),
  };
}

async function loadCatalog() {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'viewmaxxing-playback-'));
  const bundlePath = path.join(tempRoot, 'mediaService.mjs');
  await build({
    absWorkingDir: repoRoot,
    entryPoints: ['src/services/mediaService.ts'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    outfile: bundlePath,
    logLevel: 'silent',
  });
  try {
    const module = await import(pathToFileURL(bundlePath).href);
    return { catalog: module.CATALOG, getServersForItem: module.getServersForItem };
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
}

function makeRow({ source, item, season, episode, server, route, origin }) {
  const suffix = season && episode ? `-s${season}e${episode}` : '';
  const year = Number(item.year);
  const expectedDurationSeconds = season && episode
    ? item.seasons?.find(candidate => candidate.seasonNumber === season)?.episodes
      ?.find(candidate => candidate.episodeNumber === episode)?.runtimeSeconds
    : undefined;
  return {
    key: `${source}:${item.id}${suffix}:${server?.id || 'live'}`,
    source,
    itemId: item.id,
    title: item.title,
    kind: item.kind,
    tmdbId: item.tmdbId || null,
    year: Number.isInteger(year) && year > 0 ? year : null,
    providerYearAliases: Array.isArray(item.providerYearAliases) ? item.providerYearAliases : [],
    ...(Number.isFinite(Number(expectedDurationSeconds)) && Number(expectedDurationSeconds) > 0
      ? { expectedDurationSeconds: Number(expectedDurationSeconds) }
      : {}),
    season: season || null,
    episode: episode || null,
    server: server?.id || 'live-catalog',
    route,
    origin,
  };
}

function buildRows(catalog, getServersForItem, origin, mode) {
  const rows = [];
  for (const item of catalog) {
    const movieLike = item.kind === 'Movie' || !item.seasons?.length;
    if (item.status === 'offline') {
      rows.push({ key: `curated:${item.id}:excluded`, source: 'curated', itemId: item.id, title: item.title, kind: item.kind, status: 'excluded', exclusion: 'offline' });
      continue;
    }
    if (movieLike) {
      const servers = getServersForItem(item);
      if (servers.length === 0) rows.push(makeRow({ source: 'curated', item, server: null, route: '', origin }));
      for (const server of servers) rows.push(makeRow({ source: 'curated', item, server, route: server.getEmbedUrl(item), origin }));
      continue;
    }
    for (const season of item.seasons || []) {
      const episodes = mode === 'edges'
        ? season.episodes.filter((episode, index) => index === 0 || index === season.episodes.length - 1)
        : season.episodes;
      for (const episode of episodes) {
        if (episode.playbackAvailable === false) {
          rows.push({
            key: `curated:${item.id}-s${season.seasonNumber}e${episode.episodeNumber}:excluded`,
            source: 'curated', itemId: item.id, title: item.title, kind: item.kind,
            season: season.seasonNumber, episode: episode.episodeNumber,
            status: 'excluded', exclusion: 'playback-unavailable',
          });
          continue;
        }
        const servers = getServersForItem(item, season.seasonNumber, episode.episodeNumber);
        if (servers.length === 0) {
          rows.push(makeRow({ source: 'curated', item, season: season.seasonNumber, episode: episode.episodeNumber, server: null, route: '', origin }));
          continue;
        }
        for (const server of servers) {
          rows.push(makeRow({
            source: 'curated', item, season: season.seasonNumber, episode: episode.episodeNumber,
            server, route: server.getEmbedUrl(item, season.seasonNumber, episode.episodeNumber), origin,
          }));
        }
      }
    }
  }
  return rows;
}

async function loadLiveRows(origin) {
  const response = await fetchJson(`${origin}/api/catalog?source=new`, 15_000);
  if (!response.ok || !Array.isArray(response.body?.items)) {
    return { rows: [], error: response.error || response.body?.error || `HTTP ${response.status ?? 'network'}` };
  }
  const rows = response.body.items
    .filter(item => item?.tmdbId && item?.title)
    .map(item => makeRow({
      source: 'live-new',
      item: { ...item, id: `live-${item.tmdbId}`, kind: 'Movie' },
      server: { id: 'live-catalog' },
      route: `https://vidnest.fun/movie/${item.tmdbId}?server=videasy`,
      origin,
    }));
  return { rows, error: null, generatedAt: response.body.generatedAt || null, itemCount: rows.length };
}

async function readExisting(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

async function saveReport(report) {
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(`${outputPath}.tmp`, JSON.stringify(report, null, 2), 'utf8');
  await writeFile(outputPath, await readFile(`${outputPath}.tmp`));
  await rm(`${outputPath}.tmp`, { force: true });
}

function summarize(rows) {
  const counts = {};
  for (const row of rows) counts[row.status || 'pending'] = (counts[row.status || 'pending'] || 0) + 1;
  return counts;
}

function matchesFilter(row, filter) {
  if (!filter) return true;
  const needle = filter.toLowerCase();
  return [row.itemId, row.title, row.tmdbId, row.kind, row.season, row.episode]
    .filter(value => value !== null && value !== undefined)
    .some(value => String(value).toLowerCase().includes(needle));
}

const { catalog, getServersForItem } = await loadCatalog();
let rows = buildRows(catalog, getServersForItem, options.origin, options.mode);
let liveFeed = null;
if (options.includeLive) {
  liveFeed = await loadLiveRows(options.origin);
  rows = [...rows, ...liveFeed.rows];
}
if (options.filter) rows = rows.filter(row => matchesFilter(row, options.filter));
if (options.limit > 0) rows = rows.slice(0, options.limit);

const existing = options.resume ? await readExisting(path.resolve(options.resume)) : null;
const previousByKey = new Map((existing?.rows || []).map(row => [row.key, row]));
const resultByKey = new Map();
for (const row of rows) {
  const previous = previousByKey.get(row.key);
  if (previous && ['passed', 'media-only', 'excluded'].includes(previous.status)) resultByKey.set(row.key, previous);
  else resultByKey.set(row.key, row);
}
const pending = rows.filter(row => !['passed', 'media-only', 'excluded'].includes(resultByKey.get(row.key)?.status));

const report = {
  tool: 'viewmaxxing playback audit',
  version: 4,
  status: 'running',
  startedAt: new Date().toISOString(),
  completedAt: null,
  origin: options.origin,
  mode: options.mode,
  filter: options.filter || null,
  strict: options.strict,
  failOnYearDrift: options.failOnYearDrift,
  requireDuration: options.requireDuration,
  concurrency: options.concurrency,
  delayMs: options.delayMs,
  catalogTitles: catalog.length,
  catalogEpisodes: catalog.reduce((total, item) => total + (item.seasons || []).reduce((seasonTotal, season) => seasonTotal + (season.episodes || []).length, 0), 0),
  liveFeed,
  rows: rows.map(row => resultByKey.get(row.key)),
};
await saveReport(report);

console.log(`Playback audit started: ${pending.length} pending rows of ${rows.length} total.`);
let cursor = 0;
let completed = 0;
async function worker() {
  while (cursor < pending.length) {
    if (auditControl.stop) return;
    await waitForAuditBackoff();
    if (auditControl.stop) return;
    if (options.delayMs > 0) await sleep(options.delayMs);
    const row = pending[cursor];
    cursor += 1;
    const result = await auditRow(row);
    resultByKey.set(row.key, result);
    completed += 1;
    if (completed % 20 === 0 || completed === pending.length) {
      report.rows = rows.map(candidate => resultByKey.get(candidate.key));
      await saveReport(report);
      console.log(`Playback audit progress: ${completed}/${pending.length}; ${JSON.stringify(summarize(report.rows))}`);
    }
    if (auditControl.stop) {
      report.rows = rows.map(candidate => resultByKey.get(candidate.key));
      report.status = 'paused';
      report.stopReason = auditControl.reason;
      await saveReport(report);
      console.log(`Playback audit paused: ${auditControl.reason}; resume with --resume ${outputPath}`);
      return;
    }
  }
}
await Promise.all(Array.from({ length: Math.min(options.concurrency, Math.max(1, pending.length)) }, () => worker()));

report.completedAt = auditControl.stop ? null : new Date().toISOString();
report.status = auditControl.stop ? 'paused' : 'complete';
if (auditControl.stop) report.stopReason = auditControl.reason;
report.rows = rows.map(row => resultByKey.get(row.key));
report.summary = summarize(report.rows);
await saveReport(report);

const hardFailures = report.rows.filter(row => row.status === 'failed');
const blocked = report.rows.filter(row => row.status === 'blocked');
const mediaOnly = report.rows.filter(row => row.status === 'media-only');
const yearDriftRows = report.rows.filter(row => Array.isArray(row.identityWarnings) && row.identityWarnings.length > 0);
console.log(`Playback audit complete: ${JSON.stringify(report.summary)}`);
console.log(`Playback audit report: ${outputPath}`);
if (yearDriftRows.length > 0) {
  console.log(`Playback audit year-drift warnings: ${yearDriftRows.length}`);
}
for (const row of [...hardFailures, ...blocked, ...(options.strict ? mediaOnly : [])].slice(0, 30)) {
  console.log(`- ${row.status}: ${row.title}${row.season ? ` S${row.season}E${row.episode}` : ''} (${row.failure || 'unknown'})`);
}
if (auditControl.stop) process.exitCode = 2;
else if (
  hardFailures.length > 0
  || (blocked.length > 0 && !options.allowBlocked)
  || (options.strict && mediaOnly.length > 0)
  || (options.failOnYearDrift && yearDriftRows.length > 0)
) process.exitCode = 1;
