import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import {
  ANIME_MEDIA_HOST,
  ANIME_PROXY_HOST,
  isAnimeMediaHost,
  isApprovedMediaHost,
  isDirectMediaHost,
  isHlsMediaHost,
  LEGACY_ANIME_MEDIA_HOST,
  MEDIA_PROXY_HOST,
} from './functions/_shared/mediaRelayPolicy';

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
              providerHeaders = Object.fromEntries(
                Object.entries(decoded).filter(([key, value]) => typeof key === 'string' && typeof value === 'string'),
              ) as Record<string, string>;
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

          const isProviderProxy = sourceUrl.hostname === MEDIA_PROXY_HOST
            || sourceUrl.hostname === ANIME_PROXY_HOST;
          const isKnownMediaHost = isApprovedMediaHost(sourceUrl.hostname);
          if (sourceUrl.hostname === LEGACY_ANIME_MEDIA_HOST && sourceUrl.pathname.startsWith('/anime/')) {
            sourceUrl.hostname = ANIME_MEDIA_HOST;
          }
          const isAnimeSource = isAnimeMediaHost(sourceUrl.hostname);
          const isDirectSource = isDirectMediaHost(sourceUrl.hostname);
          const isHlsSource = isHlsMediaHost(sourceUrl.hostname);
          if (!isProviderProxy && !isKnownMediaHost && !isAnimeSource && !isDirectSource && !isHlsSource) {
            response.statusCode = 403;
            response.setHeader('content-type', 'application/json');
            response.end(JSON.stringify({ error: 'Stream source is not on the approved media relay.' }));
            return;
          }

          let upstreamUrl = sourceUrl.toString();
          if (isKnownMediaHost) {
            const proxyParams = new URLSearchParams({
              url: upstreamUrl,
              headers: JSON.stringify(providerHeaders),
            });
            upstreamUrl = `https://${MEDIA_PROXY_HOST}/proxy?${proxyParams.toString()}`;
          } else if (isAnimeSource) {
            const proxyParams = new URLSearchParams({
              url: upstreamUrl,
              ref: 'https://megaplay.buzz/',
            });
            upstreamUrl = `https://${ANIME_PROXY_HOST}/fetch?${proxyParams.toString()}`;
          }

          try {
            const upstream = await fetch(upstreamUrl, {
              headers: {
                Accept: request.headers.accept || '*/*',
                ...(request.headers.range ? { Range: request.headers.range } : {}),
              },
            });
            const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
            const body = await upstream.arrayBuffer();
            const bodyPrefix = new TextDecoder().decode(body.slice(0, 6));
            response.statusCode = upstream.status;
            response.setHeader('content-type', contentType);
            response.setHeader('cache-control', 'no-store');
            response.setHeader('access-control-allow-origin', '*');
            response.setHeader('access-control-expose-headers', 'Content-Length, Content-Range, Accept-Ranges');
            if (contentType.includes('mpegurl') || new TextDecoder().decode(body.slice(0, 7)) === '#EXTM3U') {
              const playlist = new TextDecoder().decode(body);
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
                  const relayParams = new URLSearchParams({ source: relaySource });
                  return `/api/vidnest/stream?${relayParams.toString()}`;
                };
                if (trimmed && !trimmed.startsWith('#')) return rewrite(trimmed);
                return line.replace(/URI="([^"]+)"/g, (_match, value) => `URI="${rewrite(value)}"`);
              }).join('\n');
              response.setHeader('content-type', 'application/vnd.apple.mpegurl');
              response.end(rewritten);
              return;
            }
            if (bodyPrefix === 'WEBVTT') response.setHeader('content-type', 'text/vtt');
            response.end(Buffer.from(body));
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
          lamda: 'allmovies',
          prime: 'vidrock',
          moviebox: 'moviebox',
          videasy: 'videasy',
          zeta: 'nextgencloudfabric',
          catflix: 'buzz',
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
              anitaku: `hianime/anime/${parts[1]}/${parts[2]}/${parts[3]}/hd-2`,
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
          const upstreamUrl = new URL(`https://new.vidnest.fun/${upstreamPath}`);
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
