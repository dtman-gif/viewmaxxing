import { MediaItem } from '../types/media';

export type OfficialWatchProviderGroupKey = 'flatrate' | 'free' | 'ads' | 'rent' | 'buy';

export interface OfficialWatchProvider {
  id: number;
  name: string;
  logoUrl: string | null;
}

export interface OfficialWatchProviderGroup {
  key: OfficialWatchProviderGroupKey;
  label: string;
  providers: OfficialWatchProvider[];
}

export interface OfficialWatchAvailability {
  tmdbId: string;
  kind: 'movie' | 'tv';
  region: string;
  tmdbUrl: string;
  groups: OfficialWatchProviderGroup[];
  source: string;
}

const GROUP_KEYS = new Set<OfficialWatchProviderGroupKey>(['flatrate', 'free', 'ads', 'rent', 'buy']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isProvider(value: unknown): value is OfficialWatchProvider {
  if (!isRecord(value)) return false;
  return Number.isInteger(value.id)
    && typeof value.name === 'string'
    && (value.logoUrl === null || typeof value.logoUrl === 'string');
}

function isGroup(value: unknown): value is OfficialWatchProviderGroup {
  if (!isRecord(value) || typeof value.key !== 'string' || !GROUP_KEYS.has(value.key as OfficialWatchProviderGroupKey)) {
    return false;
  }
  return typeof value.label === 'string'
    && Array.isArray(value.providers)
    && value.providers.every(isProvider);
}

export async function fetchOfficialWatchAvailability(
  item: MediaItem,
  region = 'US',
): Promise<OfficialWatchAvailability | null> {
  if (!item.tmdbId || !/^\d{1,10}$/.test(item.tmdbId)) return null;

  const kind = item.kind === 'Movie' ? 'movie' : 'tv';
  const safeRegion = /^[A-Za-z]{2}$/.test(region) ? region.toUpperCase() : 'US';
  const query = new URLSearchParams({ tmdbId: item.tmdbId, kind, region: safeRegion });

  try {
    const response = await fetch(`/api/watch-providers?${query.toString()}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) return null;

    const payload: unknown = await response.json();
    if (!isRecord(payload)
      || typeof payload.tmdbId !== 'string'
      || typeof payload.kind !== 'string'
      || (payload.kind !== 'movie' && payload.kind !== 'tv')
      || typeof payload.region !== 'string'
      || typeof payload.tmdbUrl !== 'string'
      || typeof payload.source !== 'string'
      || !Array.isArray(payload.groups)) {
      return null;
    }

    const groups = payload.groups.filter(isGroup);
    return {
      tmdbId: payload.tmdbId,
      kind: payload.kind,
      region: payload.region,
      tmdbUrl: payload.tmdbUrl,
      groups,
      source: payload.source,
    };
  } catch {
    return null;
  }
}
