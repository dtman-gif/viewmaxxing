type CatalogRequestContext = {
  request: Request;
};

type CatalogSource = {
  path: string;
  mediaType?: 'movie' | 'tv';
};

const TMDB_PROXY_BASE = 'https://dt-streamz-tmdb.maxxtopia.workers.dev/3';
const REQUEST_TIMEOUT_MS = 6500;

const SOURCES: Record<string, CatalogSource> = {
  trending: { path: 'trending/all/week' },
  movies: { path: 'movie/popular', mediaType: 'movie' },
  new: { path: 'movie/now_playing', mediaType: 'movie' },
  tv: { path: 'tv/popular', mediaType: 'tv' },
};

function json(body: Record<string, unknown>, status: number, cacheable = false): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': cacheable
        ? 'public, max-age=300, s-maxage=900, stale-while-revalidate=3600'
        : 'no-store',
    },
  });
}

export const onRequest = async ({ request }: CatalogRequestContext): Promise<Response> => {
  if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);

  const url = new URL(request.url);
  const sourceKey = url.searchParams.get('source')?.toLowerCase() || 'trending';
  const source = SOURCES[sourceKey];
  if (!source) return json({ error: 'Unsupported catalog source.' }, 400);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const upstream = await fetch(
      `${TMDB_PROXY_BASE}/${source.path}?language=en-US&page=1`,
      { headers: { Accept: 'application/json' }, signal: controller.signal },
    );
    if (!upstream.ok) return json({ error: `Catalog source returned HTTP ${upstream.status}.` }, 502);

    const payload = await upstream.json() as { results?: unknown };
    const items = Array.isArray(payload.results)
      ? payload.results.map((entry: any) => {
        if (!entry || typeof entry !== 'object') return null;
        if (entry.adult === true) return null;

        const mediaType = entry.media_type || source.mediaType;
        if (mediaType !== 'movie' && mediaType !== 'tv') return null;
        const originalLanguage = typeof entry.original_language === 'string'
          ? entry.original_language.toLowerCase()
          : '';
        if (originalLanguage && originalLanguage !== 'en') return null;

        const tmdbId = Number(entry.id);
        const title = mediaType === 'movie' ? entry.title : entry.name;
        if (!Number.isInteger(tmdbId) || !title) return null;

        const yearText = mediaType === 'movie' ? entry.release_date : entry.first_air_date;
        return {
          tmdbId: String(tmdbId),
          kind: mediaType === 'movie' ? 'Movie' : 'Series',
          title: String(title),
          year: typeof yearText === 'string' ? Number(yearText.slice(0, 4)) || null : null,
          rating: typeof entry.vote_average === 'number' ? entry.vote_average : null,
          poster: typeof entry.poster_path === 'string'
            ? `https://image.tmdb.org/t/p/w342${entry.poster_path}`
            : null,
          backdrop: typeof entry.backdrop_path === 'string'
            ? `https://image.tmdb.org/t/p/w780${entry.backdrop_path}`
            : null,
        };
      }).filter(Boolean).slice(0, 30)
      : [];

    return json({
      source: sourceKey,
      generatedAt: new Date().toISOString(),
      englishOnly: true,
      items,
    }, 200, true);
  } catch (error) {
    return json({
      error: error instanceof Error && error.name === 'AbortError'
        ? 'Catalog source timed out.'
        : 'Catalog source is unavailable.',
    }, 504);
  } finally {
    clearTimeout(timeout);
  }
};
