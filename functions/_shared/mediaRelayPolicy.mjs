// Runtime-shared media relay policy. Keep this file dependency-free so the
// Pages/Vite relays and the standalone VPS relay use the same boundary.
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
  'megavid.buzz',
  'megavid.se',
];

export const APPROVED_MEDIA_HOSTS = [
  'i-arch-400.rasta428jem.com',
  'i-arch-400.husvu445bey.com',
  'i-arch-400.geffe448mik.com',
  'i-arch-400.quske451vub.com',
  'i-cdn-0.husvu445bey.com',
  'i-cdn-0.geffe448mik.com',
];

export const DIRECT_MEDIA_HOSTS = [
  'bcdn.hakunaymatata.com',
  'macdn.aoneroom.com',
];

export const HLS_MEDIA_HOSTS = [
  'tiktoks.animanga.fun',
  'pwcloud.animanga.fun',
  'akcloud.animanga.fun',
  'authenticbrandbuilders.site',
  'scalableimpactgroup.site',
  'innovationdrivenstudio.site',
  'conversionfocusedstudio.site',
  'streamvaultsrc.click',
  'cdn6.streamraiwind.stream',
  's1.streamflixserver.site',
  's8-t25.97bf1.com',
  'embed.vidrift.net',
];

const FLIXHQ_MEDIA_HOST_PATTERN = /^ss-cf\.[a-z0-9-]+\.workers\.dev$/i;
const FLIXHQ_DIRECT_MEDIA_HOSTS = new Set(['promox.vidnest.fun', 'plainspark.top']);
// FlixHQ's title-bound promox playlist currently emits its AVC child
// playlists and fMP4 segments from this fixed CDN host. Keep the admission
// path narrow instead of treating every .top hostname as HLS media.
const FLIXHQ_CDN_MEDIA_HOSTS = new Set(['fastzebra.top']);
// The same title-bound wrapper can rotate to signed `sunN.<pool>.top` and
// `moon.<pool>.top` edges. These shapes were observed in live Snowfall S01E01
// and Bad Boys tokens. Snowfall uses `/<signed-slug>/<playlist>` while Bad Boys
// uses `/vd/<signed-token>/<playlist>`; require either signed layout and a media
// extension so the relay does not become a generic .top proxy. FlixHQ
// obfuscates some signed HLS segments with .html/.css/.js/.pdf/.webp endings;
// those are admitted only inside the same signed path shape. Cookie and
// Authorization headers remain excluded below.
const FLIXHQ_ROTATING_CDN_HOST_PATTERN = /^(?:sun\d+|moon)\.[a-z0-9-]+\.top$/i;
const FLIXHQ_CDN_MEDIA_EXTENSION_PATTERN = /\.(?:m3u8|m4s|mp4|ts|aac|m4a|mp3|vtt|webvtt|html|css|js|pdf|webp)$/i;
// FlixHQ's ss-cf wrapper can point at a second, title-bound Workers host for
// the actual playlist/segment. This is intentionally narrower than a generic
// `.workers.dev` allowlist: exactly two generated labels, a signed `q`
// parameter, a small media path, and no arbitrary query keys are required.
const FLIXHQ_SEGMENT_WORKER_HOST_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?\.workers\.dev$/i;
const FLIXHQ_SEGMENT_WORKER_PATH_PATTERN = /^\/(?:|[a-z0-9_.-]{1,128}\.(?:m3u8|m4s|mp4|ts|aac|m4a|mp3|vtt|webvtt))$/i;

export function isFlixHqWorkerMediaHost(hostname) {
  return FLIXHQ_MEDIA_HOST_PATTERN.test(hostname.trim().toLowerCase());
}

export function isFlixHqSegmentWorkerTarget(source) {
  if (!source || source.protocol !== 'https:' || source.username || source.password || source.port) return false;
  const normalizedHost = source.hostname.trim().toLowerCase();
  if (normalizedHost.split('.')[0] === 'ss-cf' || !FLIXHQ_SEGMENT_WORKER_HOST_PATTERN.test(normalizedHost)) return false;
  if (!FLIXHQ_SEGMENT_WORKER_PATH_PATTERN.test(source.pathname)) return false;
  const queryKeys = [...source.searchParams.keys()];
  if (!queryKeys.every(key => key === 'q' || key === 'type') || !source.searchParams.has('q')) return false;
  const token = source.searchParams.get('q') || '';
  const type = source.searchParams.get('type');
  return token.length >= 16
    && token.length <= 8192
    && !/[\u0000-\u001f\u007f]/.test(token)
    && (!type || type === 'hls');
}

export function filterSafeProviderHeaders(value) {
  const headers = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return headers;
  for (const key of ['Accept', 'Origin', 'Referer', 'User-Agent']) {
    const headerValue = value[key];
    if (typeof headerValue === 'string' && headerValue.length <= 2048) headers[key] = headerValue;
  }
  return headers;
}

export function isFlixHqDirectMediaSource(source) {
  return source.protocol === 'https:'
    && source.hostname === 'plainspark.top'
    && source.pathname.startsWith('/vdb/')
    && /\/(?:seg-[^/]+\.m4s|init-[^/]+\.mp4)$/i.test(source.pathname);
}

export function isFlixHqCdnMediaSource(source) {
  if (source.protocol !== 'https:' || source.username || source.password || source.port) return false;
  const hostname = source.hostname.toLowerCase();
  if (FLIXHQ_CDN_MEDIA_HOSTS.has(hostname)) {
    return source.pathname.startsWith('/vd/')
      && /\.(?:m3u8|m4s|mp4)$/i.test(source.pathname);
  }
  if (!FLIXHQ_ROTATING_CDN_HOST_PATTERN.test(hostname)) return false;
  const parts = source.pathname.split('/').filter(Boolean);
  const signedPathStart = /^[a-z0-9-]{6,64}$/i.test(parts[0])
    ? 1
    : parts.length >= 3
      && parts[0].toLowerCase() === 'vd'
      && /^[a-z0-9_-]{16,256}$/i.test(parts[1])
      ? 2
      : -1;
  return signedPathStart >= 0
    && parts.length > signedPathStart
    && parts.slice(signedPathStart).every(part => /^[a-z0-9_.-]+$/i.test(part))
    && FLIXHQ_CDN_MEDIA_EXTENSION_PATTERN.test(parts[parts.length - 1]);
}

function decodeBase64UrlJson(value) {
  try {
    const normalized = value
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(value.length / 4) * 4, '=');
    const binary = atob(normalized);
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    const decoded = JSON.parse(new TextDecoder().decode(bytes));
    return decoded && typeof decoded === 'object' && !Array.isArray(decoded)
      ? decoded
      : null;
  } catch {
    return null;
  }
}

/**
 * Resolve one FlixHQ ss-cf wrapper to its title-bound origin without widening
 * the media relay allowlist. The outer master wrapper intentionally returns
 * null because it contains a provider-specific variant map rather than one
 * direct source; child playlists and segments carry the narrow `u` payload.
 */
export function decodeFlixHqWorkerSource(sourceUrl) {
  let parsed;
  try {
    parsed = new URL(sourceUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || !isFlixHqWorkerMediaHost(parsed.hostname)) return null;

  const parts = parsed.pathname.split('/').filter(Boolean);
  const kindIndex = parts.findIndex(part => part === 'hls' || part === 'seg');
  if (kindIndex < 0 || !parts[kindIndex + 1]) return null;
  const kind = parts[kindIndex];
  let token = '';
  try {
    token = decodeURIComponent(parts[kindIndex + 1]);
  } catch {
    return null;
  }
  const payload = decodeBase64UrlJson(token);
  if (!payload || typeof payload.u !== 'string') return null;

  let target;
  try {
    target = new URL(payload.u);
  } catch {
    return null;
  }
  if (target.protocol !== 'https:') return null;

  const headers = filterSafeProviderHeaders(payload.h);
  // The outer HLS token is title-bound to promox, which then emits a second
  // token for a rotating worker. Decode that one extra hop only when it has
  // the narrow signed-worker shape above. If an older promox playlist is
  // returned directly, retain the existing /movy/ admission path.
  // When the nested target is a signed FlixHQ CDN URL, keep the title-bound
  // promox wrapper as the upstream: rotating CDN hosts can return 403 while
  // the wrapper still emits the matching fastzebra media segments. This does
  // not broaden the host allowlist or change safe-header filtering.
  if (kind === 'hls' && target.hostname.toLowerCase() === 'promox.vidnest.fun') {
    const targetParts = target.pathname.split('/').filter(Boolean);
    if (targetParts.length === 3 && targetParts[0] === 'movy' && targetParts[1] === 'pl') {
      const nestedPayload = decodeBase64UrlJson(targetParts[2]);
      if (nestedPayload && typeof nestedPayload.u === 'string') {
        try {
          const nestedTarget = new URL(nestedPayload.u);
          if (!isFlixHqSegmentWorkerTarget(nestedTarget) && !isFlixHqCdnMediaSource(nestedTarget)) return null;
          if (!isFlixHqCdnMediaSource(nestedTarget)) target = nestedTarget;
          Object.assign(headers, filterSafeProviderHeaders(nestedPayload.h));
        } catch {
          return null;
        }
      }
    }
  }
  if (kind === 'hls') {
    const isPromoxPlaylist = target.hostname.toLowerCase() === 'promox.vidnest.fun'
      && target.pathname.startsWith('/movy/');
    if (!isPromoxPlaylist
      && !isFlixHqSegmentWorkerTarget(target)
      && !isFlixHqCdnMediaSource(target)) return null;
  } else if (kind === 'seg') {
    if (!isFlixHqDirectMediaSource(target)
      && !isFlixHqSegmentWorkerTarget(target)
      && !isFlixHqCdnMediaSource(target)) return null;
  } else {
    return null;
  }
  return { url: target.toString(), headers };
}

export function isRastaMediaHost(hostname) {
  return hostname.endsWith('.rasta428jem.com')
    || hostname.endsWith('.qixno442run.com')
    || hostname.endsWith('.geffe448mik.com')
    || hostname.endsWith('.husvu445bey.com');
}

export function isAnimeMediaHost(hostname) {
  return ANIME_MEDIA_HOSTS.includes(hostname)
    || hostname.endsWith('.dpopdrop89.store')
    || hostname.endsWith('.echovideo.to')
    || hostname.endsWith('.echovideo.ru')
    || hostname.endsWith('.store')
    || hostname.endsWith('.aniwatchtv.site')
    || hostname.endsWith('.broforgotsave.online')
    || hostname.endsWith('.krussdomi.com')
    || hostname.endsWith('.megavid.se')
    || hostname.endsWith('.megavid.buzz')
    || hostname.endsWith('.dragonbyte.cc');
}

export function isApprovedMediaHost(hostname) {
  return APPROVED_MEDIA_HOSTS.includes(hostname) || isRastaMediaHost(hostname);
}

export function isDirectMediaHost(hostname) {
  return DIRECT_MEDIA_HOSTS.includes(hostname);
}

export function isHlsMediaHost(hostname) {
  return HLS_MEDIA_HOSTS.includes(hostname)
    || hostname.endsWith('.site')
    || hostname.endsWith('.individualbranding.cyou')
    || hostname.endsWith('.tiktokcdn.com');
}

function getHlsAttributeValue(line, key) {
  const match = line.match(new RegExp('(?:^|,)' + key + '=("(?:[^"]|"")*"|[^,]*)', 'i'));
  if (!match) return '';
  return match[1].trim().replace(/^"|"$/g, '').replace(/""/g, '"');
}

function classifyHlsAudioRendition(line) {
  const name = getHlsAttributeValue(line, 'NAME');
  const language = getHlsAttributeValue(line, 'LANGUAGE');
  const modes = new Set();
  const addMode = value => {
    const normalized = value.trim().toLowerCase();
    if (!normalized) return;
    if (
      /^(?:en|eng|english)(?:[-_].*)?$/i.test(normalized)
      || /\b(?:english|dub|dubbed)\b/i.test(normalized)
    ) modes.add('dub');
    if (
      /^(?:ja|jpn|japanese)(?:[-_].*)?$/i.test(normalized)
      || /\b(?:japanese|sub|subtitle|subtitles|original)\b/i.test(normalized)
    ) modes.add('sub');
  };
  addMode(name);
  addMode(language);
  return modes.size === 1 ? modes.values().next().value || null : null;
}

function setHlsBooleanAttribute(line, key, value) {
  const pattern = new RegExp('(,' + key + '=)(?:YES|NO)', 'i');
  if (pattern.test(line)) return line.replace(pattern, '$1' + value);
  return line.replace(/^#EXT-X-MEDIA:/i, '#EXT-X-MEDIA:' + key + '=' + value + ',');
}

/** Select the requested structured HLS audio rendition without changing URLs. */
export function selectHlsAudioRendition(playlist, requested) {
  const lines = playlist.split(/\r?\n/);
  const candidates = lines
    .map((line, index) => ({
      index,
      line,
      mode: /#EXT-X-MEDIA:TYPE=AUDIO\b/i.test(line)
        ? classifyHlsAudioRendition(line)
        : null,
    }))
    .filter(entry => entry.mode === requested);
  if (candidates.length === 0) return playlist;

  const selected = [...candidates].sort((left, right) => {
    const score = line => {
      const name = getHlsAttributeValue(line, 'NAME');
      const language = getHlsAttributeValue(line, 'LANGUAGE');
      let value = 0;
      if (requested === 'dub' && /^(?:en|eng|english)(?:[-_].*)?$/i.test(language)) value += 5;
      if (requested === 'sub' && /^(?:ja|jpn|japanese)(?:[-_].*)?$/i.test(language)) value += 5;
      if (requested === 'dub' && /^english$/i.test(name.trim())) value += 4;
      if (requested === 'sub' && /^japanese$/i.test(name.trim())) value += 4;
      if (/commentary|audio description|descriptive/i.test(name)) value -= 10;
      return value;
    };
    return score(right.line) - score(left.line);
  })[0];

  return lines.map((line, index) => {
    if (!/#EXT-X-MEDIA:TYPE=AUDIO\b/i.test(line)) return line;
    return setHlsBooleanAttribute(line, 'DEFAULT', index === selected.index ? 'YES' : 'NO');
  }).join('\n');
}

/** Add ENDLIST only to an explicitly VOD playlist that omitted it. */
export function normalizeVodHlsPlaylist(playlist) {
  if (!/#EXT-X-PLAYLIST-TYPE\s*:\s*VOD\b/i.test(playlist)
    || /#EXT-X-ENDLIST\b/i.test(playlist)) {
    return playlist;
  }
  return `${playlist.replace(/\s+$/, '')}\n#EXT-X-ENDLIST\n`;
}
