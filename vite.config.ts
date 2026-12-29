import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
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
} from './functions/_shared/mediaRelayPolicy';
import { decryptVidNestPayload, withStreamNonce } from './functions/_shared/vidnestCrypto';

function providerApiDevProxy() {
  return {
    name: 'viewmaxxing-provider-api-dev-proxy',
    configureServer(server: { middlewares: { use: (path: string, handler: (req: any, res: any, next: () => void) => void) => void } }) {
      server.middlewares.use('/api/vidnest', async (request, response, next) => {
        if (request.method !== 'GET') {
          next();
          return;
        }

        const parsed = new URL(request.url || '/', 'http://127.0.0.1:5173');
        const path = parsed.pathname
          .replace(/^\/api\/vidnest\/?/, '')
          .replace(/^\/?/, '');
        const parts = path.split('/').filter(Boolean);

        if (parts[0] === 'stream' && parts.length === 1) {
          const source = parsed.searchParams.get('source');
          const headersText = parsed.searchParams.get('headers') || '{}';
          let providerHeaders: Record<string, string> = {};
          try {
            const decoded = JSON.parse(headersText);
            if (decoded && typeof decoded === 'object') {
              providerHeaders = filterSafeProviderHeaders(decoded);
            }
          } catch {
            response.statusCode = 400;
            response.setHeader('content-type', 'application/json');
            response.end(JSON.stringify({ error: 'Invalid stream request.' }));
            return;
          }

          if (!source) {
            response.statusCode = 400;
            response.setHeader('content-type', 'application/json');
            response.end(JSON.stringify({ error: 'Missing stream source.' }));
            return;
          }

          let sourceUrl: URL;
          try {
            sourceUrl = new URL(source);
          } catch {
            response.statusCode = 400;
            response.setHeader('content-type', 'application/json');
            response.end(JSON.stringify({ error: 'Invalid stream source.' }));
            return;
          }

          if (sourceUrl.hostname === LEGACY_ANIME_MEDIA_HOST && sourceUrl.pathname.startsWith('/anime/')) {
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
          const isDirectSource = isDirectMediaHost(sourceUrl.hostname);
          const isHlsSource = isHlsMediaHost(sourceUrl.hostname);
          if (!isProviderProxy && !isKnownMediaHost && !isAnimeSource && !isDirectSource && !isHlsSource) {
            response.statusCode = 403;
            response.setHeader('content-type', 'application/json');
            response.end(JSON.stringify({ error: 'Stream source is not on the approved media relay.' }));
            return;
          }

          if (decodedFlixSource) {
            providerHeaders = { ...providerHeaders, ...decodedFlixSource.headers };
          }
          let upstreamUrl = decodedFlixSource?.url || sourceUrl.toString();
          if (isKnownMediaHost) {
            const proxyParams = new URLSearchParams({
              url: upstreamUrl,
              headers: JSON.stringify(providerHeaders),
            });
            upstreamUrl = `https://${MEDIA_PROXY_HOST}/proxy?${proxyParams.toString()}`;
          } else if (isAnimeSource) {
            const animeRef = providerHeaders.Referer || 'https://play.echovideo.ru/';
            const proxyParams = new URLSearchParams({
              url: upstreamUrl,
              ref: animeRef,
            });
            upstreamUrl = `https://${ANIME_PROXY_HOST}/fetch?${proxyParams.toString()}`;
          }

          try {
            // Keep local playback equivalent to the Pages relay. A provider
            // proxy URL already carries its signed provider headers; sending
            // them again can turn a valid manifest into a nested URL.
            const forwardProviderHeaders = !isProviderProxy || !!decodedFlixSource || isFlixHqSegmentWorker;
            const upstreamHeaders: Record<string, string> = {
              Accept: request.headers.accept || (forwardProviderHeaders ? providerHeaders.Accept || '*/*' : '*/*'),
              ...(request.headers.range ? { Range: request.headers.range } : {}),
            };
            if (forwardProviderHeaders) {
              if (providerHeaders.Referer) upstreamHeaders.Referer = providerHeaders.Referer;
              if (providerHeaders.Origin) upstreamHeaders.Origin = providerHeaders.Origin;
              if (providerHeaders['User-Agent']) upstreamHeaders['User-Agent'] = providerHeaders['User-Agent'];
            }
            const upstream = await fetch(upstreamUrl, {
              cache: 'no-store',
              headers: upstreamHeaders,
            });
            const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
            const body = await upstream.arrayBuffer();
            const byteView = new Uint8Array(body);
            let payloadBytes: ArrayBuffer = body;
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
              const searchLimit = Math.min(byteView.length - 376, 512);
              for (let offset = 1; offset < searchLimit; offset++) {
                if (byteView[offset] === 0x47 && byteView[offset + 188] === 0x47 && byteView[offset + 376] === 0x47) {
                  payloadBytes = body.slice(offset);
                  normalizedContentType = 'video/mp2t';
                  break;
                }
              }
            }
            const bodyPrefix = new TextDecoder().decode(body.slice(0, 6));
            response.statusCode = upstream.status;
            response.setHeader('content-type', normalizedContentType);
            response.setHeader('cache-control', 'no-store');
            response.setHeader('access-control-allow-origin', '*');
            response.setHeader('access-control-expose-headers', 'Content-Length, Content-Range, Accept-Ranges');
            if (normalizedContentType.includes('mpegurl') || new TextDecoder().decode(body.slice(0, 7)) === '#EXTM3U') {
              const rawPlaylist = new TextDecoder().decode(body);
              const playlist = normalizeVodHlsPlaylist(rawPlaylist);
              const rewritten = playlist.split(/\r?\n/).map(line => {
                const trimmed = line.trim();
                const rewrite = (value: string) => {
                  const upstreamUrlObject = new URL(upstreamUrl);
                  const baseSource = upstreamUrlObject.hostname === ANIME_PROXY_HOST
                    ? upstreamUrlObject.searchParams.get('url') || upstreamUrl
                    : upstreamUrl;
                  const absolute = new URL(value, baseSource).toString();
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
              response.setHeader('content-type', 'application/vnd.apple.mpegurl');
              response.setHeader('content-length', String(Buffer.byteLength(rewritten, 'utf8')));
              response.end(rewritten);
              return;
            }
            response.setHeader('content-length', String(payloadBytes.byteLength));
            if (bodyPrefix === 'WEBVTT') response.setHeader('content-type', 'text/vtt');
            response.end(Buffer.from(payloadBytes));
          } catch {
            response.statusCode = 504;
            response.setHeader('content-type', 'application/json');
            response.end(JSON.stringify({ error: 'Stream relay is unavailable.' }));
          }
          return;
        }

        const isAnimeRoute = parts[0] === 'anime';
        const provider = parsed.searchParams.get('server')?.toLowerCase()
          || (isAnimeRoute ? 'hianime' : 'lamda');
        let upstreamPath = '';

        const providerRoutes: Record<string, string> = {
          lamda: 'ophim',
          prime: 'rpmvid',
          delta: 'allmovies',
          filxer: 'rogflix',
          moviebox: 'moviebox',
          videasy: 'videasy',
          zeta: 'nextgencloudfabric',
          catflix: 'yflix',
        };
        const providerRoute = providerRoutes[provider];
        if (providerRoute || isAnimeRoute) {
          if (providerRoute && parts[0] === 'movie' && /^\d+$/.test(parts[1] || '') && parts.length === 2) {
            upstreamPath = `${providerRoute}/movie/${parts[1]}`;
          } else if (
            providerRoute
            && parts[0] === 'tv'
            && /^\d+$/.test(parts[1] || '')
            && /^\d+$/.test(parts[2] || '')
            && /^\d+$/.test(parts[3] || '')
            && parts.length === 4
          ) {
            upstreamPath = `${providerRoute}/tv/${parts[1]}/${parts[2]}/${parts[3]}`;
          } else if (
            parts[0] === 'anime'
            && /^\d+$/.test(parts[1] || '')
            && /^\d+$/.test(parts[2] || '')
            && (parts[3] === 'dub' || parts[3] === 'sub')
            && parts.length === 4
          ) {
            const animeProviderPaths: Record<string, string> = {
              aniwave: `aniwave_hls/${parts[1]}/${parts[2]}/${parts[3]}`,
              megaplay: `animehub/${parts[1]}/${parts[2]}/${parts[3]}`,
              anitaku: `hianime/anime/${parts[1]}/${parts[2]}/${parts[3]}/hd-1`,
              hianime: `hianime/anime/${parts[1]}/${parts[2]}/${parts[3]}/hd-2`,
            };
            upstreamPath = animeProviderPaths[provider] || '';
          }
        }

        if (!upstreamPath) {
          response.statusCode = 404;
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify({ error: 'Unsupported direct playback route.' }));
          return;
        }

        try {
          // Keep the development proxy on the same approved VidNest origin as
          // the Pages function and native Tauri resolver. The old host now
          // returns a stale/blocked route and made local playback differ from
          // the shipped app.
          const upstreamUrl = new URL(withStreamNonce(`https://promox.vidnest.fun/${upstreamPath}`));
          const retry = parsed.searchParams.get('dt_retry');
          if (retry) upstreamUrl.searchParams.set('dt_retry', retry);
          const upstream = await fetch(upstreamUrl.toString(), {
            headers: isAnimeRoute
              ? {
                Accept: 'application/json',
                Referer: 'https://megaplay.buzz/',
                Origin: 'https://megaplay.buzz',
                'User-Agent': 'Mozilla/5.0',
              }
              : { Accept: 'application/json' },
          });
          response.statusCode = upstream.status;
          response.setHeader('content-type', upstream.headers.get('content-type') || 'application/json');
          response.setHeader('cache-control', 'no-store');
          if (upstream.ok) {
            try {
              const rawBody = await upstream.json();
              const payload = await decryptVidNestPayload(rawBody);
              response.end(JSON.stringify(payload));
              return;
            } catch {
              // fallback to raw buffer
            }
          }
          response.end(Buffer.from(await upstream.arrayBuffer()));
        } catch {
          response.statusCode = 504;
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify({ error: 'Provider resolver is unavailable.' }));
        }
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), providerApiDevProxy()],
  build: {
    // HLS is a vendor fallback loaded only for non-native HLS playback. Keep
    // the warning just above its current size while preserving warnings for
    // growth in the initial bundle or player/runtime chunks.
    chunkSizeWarningLimit: 550,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, '/');
          if (normalizedId.includes('/node_modules/hls.js/')) return 'hls-runtime';
          if (normalizedId.endsWith('/src/services/directPlaybackService.ts')) return 'playback-runtime';
          return undefined;
        },
      },
    },
  },
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8765',
        changeOrigin: true,
      },
    },
  },
});
