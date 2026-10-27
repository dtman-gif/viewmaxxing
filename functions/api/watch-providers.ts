type WatchProvidersRequestContext = {
  request: Request;
};

type ProviderGroupKey = 'flatrate' | 'free' | 'ads' | 'rent' | 'buy';

const TMDB_PROXY_BASE = 'https://dt-streamz-tmdb.maxxtopia.workers.dev/3';
const REQUEST_TIMEOUT_MS = 6500;
const GROUPS: Array<{ key: ProviderGroupKey; label: string }> = [
  { key: 'flatrate', label: 'Included with subscription' },
  { key: 'free', label: 'Free' },
  { key: 'ads', label: 'Free with ads' },
  { key: 'rent', label: 'Rent' },
  { key: 'buy', label: 'Buy' },
];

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function safeTmdbUrl(value: unknown, kind: 'movie' | 'tv', tmdbId: string, region: string): string {
  const fallback = `https://www.themoviedb.org/${kind}/${tmdbId}/watch?locale=${region}`;
  if (typeof value !== 'string' || !value) return fallback;

  try {
    const candidate = new URL(value);
    const allowedHost = candidate.hostname === 'www.themoviedb.org'
      || candidate.hostname === 'themoviedb.org';
    return candidate.protocol === 'https:' && allowedHost ? candidate.toString() : fallback;
  } catch {
    return fallback;
  }
}

function normalizeProviders(value: unknown): Array<{ id: number; name: string; logoUrl: string | null }> {
  if (!Array.isArray(value)) return [];

  const seen = new Set<number>();
  const providers: Array<{ id: number; name: string; logoUrl: string | null }> = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const id = Number(entry.provider_id);
    const name = typeof entry.provider_name === 'string' ? entry.provider_name.trim() : '';
    if (!Number.isInteger(id) || id <= 0 || !name || seen.has(id)) continue;
    seen.add(id);
    const logoPath = typeof entry.logo_path === 'string' && entry.logo_path.startsWith('/')
      ? entry.logo_path
      : null;
    providers.push({
      id,
      name,
      logoUrl: logoPath ? `https://image.tmdb.org/t/p/w92${logoPath}` : null,
    });
    if (providers.length >= 12) break;
  }
  return providers;
}

export const onRequest = async ({ request }: WatchProvidersRequestContext): Promise<Response> => {
  if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);

  const url = new URL(request.url);
  const tmdbId = url.searchParams.get('tmdbId')?.trim() || '';
  const kind = url.searchParams.get('kind')?.toLowerCase();
  const requestedRegion = url.searchParams.get('region')?.trim().toUpperCase() || 'US';

  if (!/^\d{1,10}$/.test(tmdbId)) return json({ error: 'A valid TMDB id is required.' }, 400);
  if (kind !== 'movie' && kind !== 'tv') return json({ error: 'Kind must be movie or tv.' }, 400);
  if (!/^[A-Z]{2}$/.test(requestedRegion)) return json({ error: 'Region must be a two-letter code.' }, 400);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const upstreamPath = `${kind}/${tmdbId}/watch/providers`;

  try {
    const upstream = await fetch(`${TMDB_PROXY_BASE}/${upstreamPath}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!upstream.ok) return json({ error: `Availability source returned HTTP ${upstream.status}.` }, 502);

    const payload = await upstream.json() as Record<string, unknown>;
    const results = isRecord(payload.results) ? payload.results : {};
    const regionRecord = isRecord(results[requestedRegion]) ? results[requestedRegion] : {};
    const groups = GROUPS.map(group => ({
      key: group.key,
      label: group.label,
      providers: normalizeProviders(regionRecord[group.key]),
    })).filter(group => group.providers.length > 0);

    return json({
      tmdbId,
      kind,
      region: requestedRegion,
      tmdbUrl: safeTmdbUrl(regionRecord.link, kind, tmdbId, requestedRegion),
      groups,
      source: 'TMDB / JustWatch availability',
    }, 200, true);
  } catch (error) {
    return json({
      error: error instanceof Error && error.name === 'AbortError'
        ? 'Availability source timed out.'
        : 'Availability source is unavailable.',
    }, 504);
  } finally {
    clearTimeout(timeout);
  }
};
