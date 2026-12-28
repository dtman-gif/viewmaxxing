import type { MediaItem } from '../types/media';

const CACHE_KEY = 'viewmaxxing.external-id-cache.v1';
const CACHE_LIMIT = 256;
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
type ExternalIdCache = Record<string, { value: string | null; expiresAt: number }>;
const memoryCache = new Map<string, { value: string | null; expiresAt: number }>();

function readCache(): ExternalIdCache {
  try {
    const value = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') as ExternalIdCache;
    return value && typeof value === 'object' ? value : {};
  } catch { return {}; }
}

function writeCache(cache: ExternalIdCache): void {
  try {
    const entries = Object.entries(cache).sort((a, b) => b[1].expiresAt - a[1].expiresAt).slice(0, CACHE_LIMIT);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch { /* localStorage is an optimization, never a playback gate */ }
}

function normalizeImdbId(value: unknown): string | null {
  return typeof value === 'string' && /^tt\d+$/.test(value.trim()) ? value.trim() : null;
}

export function formatStremioVideoId(imdbId: string, kind: MediaItem['kind'], season = 1, episode = 1): string {
  const normalized = normalizeImdbId(imdbId) || imdbId;
  return kind === 'Movie' ? normalized : `${normalized}:${season}:${episode}`;
}

export function clearExternalIdCache(): void {
  memoryCache.clear();
  try { localStorage.removeItem(CACHE_KEY); } catch { /* ignore */ }
}

export async function resolveImdbId(
  item: Pick<MediaItem, 'id' | 'kind' | 'tmdbId' | 'imdbId'>,
  options: { fetchImpl?: typeof fetch; apiKey?: string } = {},
): Promise<string | null> {
  const fast = normalizeImdbId(item.imdbId);
  if (fast) return fast;
  if (!item.tmdbId) return null;
  const key = `${item.kind}:${item.tmdbId}`;
  const memoryCached = memoryCache.get(key);
  if (memoryCached && memoryCached.expiresAt > Date.now()) return memoryCached.value;
  const cache = readCache();
  const cached = cache[key];
  if (cached && cached.expiresAt > Date.now()) {
    memoryCache.set(key, cached);
    return cached.value;
  }
  const apiKey = options.apiKey || (import.meta.env as { VITE_TMDB_API_KEY?: string }).VITE_TMDB_API_KEY;
  if (!apiKey) return null;
  const fetchImpl = options.fetchImpl || fetch;
  const mediaType = item.kind === 'Movie' ? 'movie' : 'tv';
  try {
    const response = await fetchImpl(`https://api.themoviedb.org/3/${mediaType}/${encodeURIComponent(item.tmdbId)}/external_ids?api_key=${encodeURIComponent(apiKey)}`);
    if (!response.ok) return null;
    const payload = await response.json() as { imdb_id?: unknown };
    const value = normalizeImdbId(payload.imdb_id);
    const entry = { value, expiresAt: Date.now() + CACHE_TTL_MS };
    memoryCache.set(key, entry);
    cache[key] = entry;
    writeCache(cache);
    return value;
  } catch { return null; }
}
