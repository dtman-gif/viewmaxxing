import { MediaItem, Season } from '../types/media';

export type EpisodeTitleMap = Record<number, Record<number, string>>;

interface TvMazeEpisode {
  season?: number;
  number?: number;
  name?: string;
}

interface TvMazeResponse {
  _embedded?: {
    episodes?: TvMazeEpisode[];
  };
}

interface AniListStreamingEpisode {
  title?: string;
}

interface AniListMediaResponse {
  data?: {
    Media?: {
      streamingEpisodes?: AniListStreamingEpisode[];
    };
  };
}

interface AniListSearchResponse {
  data?: {
    Media?: {
      id?: number;
    };
  };
}

const CACHE = new Map<string, EpisodeTitleMap>();
const IN_FLIGHT = new Map<string, Promise<EpisodeTitleMap>>();
const REQUEST_TIMEOUT_MS = 4500;

/**
 * Best-effort episode-name enrichment. The catalog remains usable without
 * this data: generated episodes keep their "Episode N" label whenever a
 * metadata source is unavailable, blocked, or incomplete.
 */
export function fetchEpisodeTitleMap(item: MediaItem): Promise<EpisodeTitleMap> {
  const key = `${item.kind}:${item.id}`;
  const cached = CACHE.get(key);
  if (cached) return Promise.resolve(cached);

  const pending = IN_FLIGHT.get(key);
  if (pending) return pending;

  const request = loadEpisodeTitleMap(item)
    .catch(() => ({}))
    .then(result => {
      CACHE.set(key, result);
      IN_FLIGHT.delete(key);
      return result;
    });
  IN_FLIGHT.set(key, request);
  return request;
}

export function applyEpisodeTitleMap(seasons: Season[], titleMap: EpisodeTitleMap): Season[] {
  return seasons.map(season => {
    const titles = titleMap[season.seasonNumber];
    if (!titles) return season;

    return {
      ...season,
      episodes: season.episodes.map(episode => {
        const title = titles[episode.episodeNumber]?.trim();
        return title ? { ...episode, title } : episode;
      }),
    };
  });
}

async function loadEpisodeTitleMap(item: MediaItem): Promise<EpisodeTitleMap> {
  if (item.kind === 'Movie' || !item.seasons?.length) return {};

  if (item.kind === 'Series') {
    return fetchTvMazeTitles(item.title);
  }

  // TVMaze is also useful for anime entries that have a conventional TV
  // listing (for example Solo Leveling), while AniList is the better source
  // for streaming-only seasonal records. Merge both without letting either
  // failure block the other.
  const tvMazePromise = fetchTvMazeTitles(item.title);
  const seasonIds = item.anilistSeasonIds || await findAniListSeasonId(item.title);
  if (!seasonIds) return tvMazePromise;

  const entries = await Promise.all(
    Object.entries(seasonIds).map(async ([season, id]) => {
      const seasonNumber = Number(season);
      const episodeCount = item.seasons?.find(s => s.seasonNumber === seasonNumber)?.episodeCount || 0;
      const titles = await fetchAniListTitles(id);
      return [seasonNumber, mapAniListTitles(titles, episodeCount)] as const;
    }),
  );

  const anilistTitles = Object.fromEntries(
    entries.filter(([, titles]) => Object.keys(titles).length > 0),
  );
  return mergeTitleMaps(await tvMazePromise, anilistTitles);
}

function mergeTitleMaps(base: EpisodeTitleMap, overlay: EpisodeTitleMap): EpisodeTitleMap {
  const merged: EpisodeTitleMap = {};
  for (const [season, titles] of Object.entries(base)) {
    merged[Number(season)] = { ...titles };
  }
  for (const [season, titles] of Object.entries(overlay)) {
    merged[Number(season)] = { ...(merged[Number(season)] || {}), ...titles };
  }
  return merged;
}

async function fetchTvMazeTitles(title: string): Promise<EpisodeTitleMap> {
  const data = await fetchJson<TvMazeResponse>(
    `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(title)}&embed=episodes`,
  );
  const result: EpisodeTitleMap = {};
  for (const episode of data?._embedded?.episodes || []) {
    const season = Number(episode.season);
    const number = Number(episode.number);
    const name = episode.name?.trim();
    if (!Number.isInteger(season) || !Number.isInteger(number) || !name) continue;
    result[season] ||= {};
    result[season][number] = name;
  }
  return result;
}

async function fetchAniListTitles(id: string): Promise<string[]> {
  const query = `query($id: Int){ Media(id: $id, type: ANIME) { streamingEpisodes { title } } }`;
  const data = await postJson<AniListMediaResponse>('https://graphql.anilist.co', {
    query,
    variables: { id: Number(id) },
  });
  return (data?.data?.Media?.streamingEpisodes || [])
    .map(episode => episode.title?.trim() || '')
    .filter(Boolean);
}

async function findAniListSeasonId(title: string): Promise<Record<number, string> | undefined> {
  const query = `query($search: String){ Media(search: $search, type: ANIME, sort: SEARCH_MATCH) { id } }`;
  const data = await postJson<AniListSearchResponse>('https://graphql.anilist.co', {
    query,
    variables: { search: title },
  });
  const id = data?.data?.Media?.id;
  return id ? { 1: String(id) } : undefined;
}

function mapAniListTitles(rawTitles: string[], episodeCount: number): Record<number, string> {
  if (!episodeCount || rawTitles.length === 0) return {};

  const parsed = rawTitles
    .map(title => {
      const match = title.match(/(?:episode|ep\.?)\s*(\d+)/i);
      return {
        number: match ? Number(match[1]) : undefined,
        title: cleanEpisodeTitle(title),
      };
    })
    .filter(entry => entry.title.length > 0);

  if (parsed.length === episodeCount) {
    return Object.fromEntries(
      parsed
        .sort((a, b) => (a.number || 0) - (b.number || 0))
        .map((entry, index) => [index + 1, entry.title]),
    );
  }

  return Object.fromEntries(
    parsed
      .filter(entry => entry.number && entry.number >= 1 && entry.number <= episodeCount)
      .map(entry => [entry.number as number, entry.title]),
  );
}

function cleanEpisodeTitle(title: string): string {
  return title
    .replace(/^\s*(?:episode|ep\.?)\s*\d+\s*(?:-|:|\|)\s*/i, '')
    .trim();
}

async function fetchJson<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    return await response.json() as T;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T | null> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return await response.json() as T;
  } finally {
    window.clearTimeout(timeout);
  }
}
