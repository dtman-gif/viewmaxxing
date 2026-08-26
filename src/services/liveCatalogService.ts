import { MediaItem } from '../types/media';
import { getMediaByTmdbId } from './mediaService';

export type LiveCatalogSource = 'trending' | 'movies' | 'tv';

interface LiveCatalogPayload {
  items?: Array<{ tmdbId?: string }>;
}

interface CachedCatalog {
  fetchedAt: number;
  ids: string[];
}

const CACHE_KEY = 'vm_live_catalog_v1';
const CACHE_TTL_MS = 15 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 7000;
const IN_FLIGHT = new Map<LiveCatalogSource, Promise<MediaItem[]>>();

/**
 * APKBox-style cache-first browse refresh for the web catalog. The remote
 * feed only supplies ranking hints; intersecting it with our compiled catalog
 * means a live TMDB result can never introduce an unreviewed playback route.
 */
export function fetchLiveCatalogPulse(source: LiveCatalogSource): Promise<MediaItem[]> {
  const cached = readCached(source);
  if (cached) return Promise.resolve(cached);

  const pending = IN_FLIGHT.get(source);
  if (pending) return pending;

  const request = loadLiveCatalogPulse(source)
    .catch(() => readStale(source))
    .then(items => {
      IN_FLIGHT.delete(source);
      return items;
    });
  IN_FLIGHT.set(source, request);
  return request;
}

async function loadLiveCatalogPulse(source: LiveCatalogSource): Promise<MediaItem[]> {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`/api/catalog?source=${source}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Catalog refresh failed (${response.status}).`);
    const payload = await response.json() as LiveCatalogPayload;
    const ids = (payload.items || [])
      .map(item => item.tmdbId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    const items = mapIds(ids, source);
    writeCached(source, ids);
    return items;
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

function mapIds(ids: string[], source: LiveCatalogSource): MediaItem[] {
  const seen = new Set<string>();
  return ids
    .map(id => getMediaByTmdbId(id))
    .filter((item): item is MediaItem => {
      if (!item || seen.has(item.id)) return false;
      if (source === 'movies' && item.kind !== 'Movie') return false;
      if (source === 'tv' && item.kind === 'Movie') return false;
      seen.add(item.id);
      return true;
    })
    .slice(0, 8);
}

function readCached(source: LiveCatalogSource): MediaItem[] | null {
  const entry = readCacheEntry(source);
  if (!entry || Date.now() - entry.fetchedAt >= CACHE_TTL_MS) return null;
  return mapIds(entry.ids, source);
}

function readStale(source: LiveCatalogSource): MediaItem[] {
  return mapIds(readCacheEntry(source)?.ids || [], source);
}

function readCacheEntry(source: LiveCatalogSource): CachedCatalog | null {
  try {
    const raw = localStorage.getItem(`${CACHE_KEY}:${source}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedCatalog>;
    if (!Array.isArray(parsed.ids) || typeof parsed.fetchedAt !== 'number') return null;
    return {
      fetchedAt: parsed.fetchedAt,
      ids: parsed.ids.filter((id): id is string => typeof id === 'string'),
    };
  } catch {
    return null;
  }
}

function writeCached(source: LiveCatalogSource, ids: string[]): void {
  try {
    localStorage.setItem(`${CACHE_KEY}:${source}`, JSON.stringify({
      fetchedAt: Date.now(),
      ids,
    } satisfies CachedCatalog));
  } catch {
    // The browse pulse is an enhancement; private mode/storage limits must
    // never interfere with the compiled catalog or playback.
  }
}
