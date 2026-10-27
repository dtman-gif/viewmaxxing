import { MediaItem } from '../types/media';
import { getMediaByTmdbId } from './mediaService';

export type LiveCatalogSource = 'trending' | 'movies' | 'new' | 'tv';

export interface LiveCatalogItem {
  tmdbId?: string;
  kind?: 'Movie' | 'Series';
  title?: string;
  year?: number | null;
  rating?: number | null;
  poster?: string | null;
  backdrop?: string | null;
}

interface LiveCatalogPayload {
  items?: LiveCatalogItem[];
}

interface CachedCatalog {
  fetchedAt: number;
  items: LiveCatalogItem[];
}

const CACHE_KEY = 'vm_live_catalog_v3';
const CACHE_TTL_MS = 15 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 7000;
const IN_FLIGHT = new Map<LiveCatalogSource, Promise<MediaItem[]>>();

/**
 * APKBox-style cache-first browse refresh for the web catalog. The remote
 * feed supplies ranking hints for known identities. Unknown discovery cards are
 * intentionally withheld until they pass the same catalog admission and native
 * canary used for curated titles; a TMDB listing alone must never put a new
 * playback button in front of a user.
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
    const sourceItems = Array.isArray(payload.items) ? payload.items : [];
    const items = mapItems(sourceItems, source);
    writeCached(source, sourceItems);
    return items;
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

function mapItems(sourceItems: LiveCatalogItem[], source: LiveCatalogSource): MediaItem[] {
  const seen = new Set<string>();
  return sourceItems
    .map(entry => {
      const tmdbId = typeof entry.tmdbId === 'string' ? entry.tmdbId : '';
      if (!/^\d+$/.test(tmdbId)) return undefined;

      const curated = getMediaByTmdbId(tmdbId);
      if (curated) return curated;

      // New records need an explicit metadata contract plus a native playback
      // canary before admission. This browse pulse has no such certificate, so
      // keep unknown titles out rather than showing a likely-broken card.
      return undefined;
    })
    .filter((item): item is MediaItem => {
      if (!item || seen.has(item.id)) return false;
      if ((source === 'movies' || source === 'new') && item.kind !== 'Movie') return false;
      if (source === 'tv' && item.kind === 'Movie') return false;
      seen.add(item.id);
      return true;
    })
    .slice(0, 8);
}

function readCached(source: LiveCatalogSource): MediaItem[] | null {
  const entry = readCacheEntry(source);
  if (!entry || Date.now() - entry.fetchedAt >= CACHE_TTL_MS) return null;
  return mapItems(entry.items, source);
}

function readStale(source: LiveCatalogSource): MediaItem[] {
  return mapItems(readCacheEntry(source)?.items || [], source);
}

function readCacheEntry(source: LiveCatalogSource): CachedCatalog | null {
  try {
    const raw = localStorage.getItem(`${CACHE_KEY}:${source}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedCatalog>;
    if (!Array.isArray(parsed.items) || typeof parsed.fetchedAt !== 'number') return null;
    return {
      fetchedAt: parsed.fetchedAt,
      items: parsed.items.filter(item => item && typeof item === 'object') as LiveCatalogItem[],
    };
  } catch {
    return null;
  }
}

function writeCached(source: LiveCatalogSource, items: LiveCatalogItem[]): void {
  try {
    localStorage.setItem(`${CACHE_KEY}:${source}`, JSON.stringify({
      fetchedAt: Date.now(),
      items,
    } satisfies CachedCatalog));
  } catch {
    // The browse pulse is an enhancement; private mode/storage limits must
    // never interfere with the compiled catalog or playback.
  }
}
