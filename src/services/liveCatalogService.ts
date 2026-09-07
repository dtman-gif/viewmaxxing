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
 * feed supplies ranking hints for known identities and bounded movie discovery
 * cards for popular and newly released titles. Discovery cards are visibly labelled and are sent
 * through the same title-identity and advancing-frame playback checks; no
 * provider is advertised as healthy merely because TMDB listed the title.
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

      // New TV records need season metadata before they can be safe to play.
      // Let the live feed rank known TV identities, while allowing a new movie
      // to appear as a clearly-labelled discovery card and pass through the
      // same identity-gated native resolver when the user starts it.
      if (source === 'tv' || entry.kind !== 'Movie' || !entry.title || !entry.poster || !entry.backdrop) {
        return undefined;
      }

      return {
        id: `live-movie-${tmdbId}`,
        tmdbId,
        title: entry.title,
        kind: 'Movie',
        year: typeof entry.year === 'number' && entry.year > 0 ? entry.year : new Date().getFullYear(),
        rating: typeof entry.rating === 'number' ? entry.rating : undefined,
        poster: entry.poster,
        backdrop: entry.backdrop,
        synopsis: 'Newly discovered from the live catalog feed. Playback is verified at start and stays fail-closed if the returned media does not match this title.',
        genres: ['Movie', 'Live Catalog'],
        catalogOrigin: 'live',
      } satisfies MediaItem;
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
