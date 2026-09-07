import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '..');
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'viewmaxxing-catalog-'));
const bundlePath = path.join(tempRoot, 'mediaService.mjs');

const issues = [];
const warnings = [];
const addIssue = (message) => issues.push(message);
const addWarning = (message) => warnings.push(message);

function isValidUrl(value) {
  try {
    return Boolean(new URL(value));
  } catch {
    return false;
  }
}

function routeKind(url) {
  if (!isValidUrl(url)) return null;
  const pathname = new URL(url).pathname;
  if (pathname.includes('/movie/')) return 'movie';
  if (pathname.includes('/tv/')) return 'tv';
  if (pathname.includes('/anime/')) return 'anime';
  if (pathname.includes('/animepahe/')) return 'anime';
  if (url.includes('archive.org')) return 'archive';
  return 'other';
}

function getServerUrl(server, item, season = 1, episode = 1) {
  if (!server || typeof server.getEmbedUrl !== 'function') return '';
  try {
    return server.getEmbedUrl(item, season, episode) || '';
  } catch {
    return '';
  }
}

function routeLooksSafe(url, item, episode) {
  const kind = routeKind(url);
  if (kind === 'archive') return true;
  if (!url.startsWith('https://vidnest.fun/')) return false;

  const parsed = new URL(url);
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (kind === 'movie') {
    return segments.length >= 2 && segments[1] === String(item.tmdbId);
  }
  if (kind === 'tv' || kind === 'anime') {
    if (segments.length < 3) return false;
    if (kind === 'tv') {
      const requestedEpisode = Number(segments[3]);
      return segments[1] === String(item.tmdbId)
        && Number(segments[2]) === episode.seasonNumber
        && Number.isInteger(requestedEpisode)
        && requestedEpisode === episode.episodeNumber;
    }
    // Anime provider numbering can intentionally be continuous across UI
    // seasons, so validate the route shape and AniList identity without
    // forcing providerEpisode === the visible episode number.
    const providerEpisode = Number(segments[2]);
    const knownAnimeIds = new Set([
      ...Object.values(item.anilistSeasonIds ?? {}).map(String),
      ...(Object.values(item.anilistEpisodeRoutes ?? {}).flat() ?? []).map(route => String(route.anilistId)),
    ]);
    return Number.isInteger(providerEpisode)
      && providerEpisode > 0
      && (!knownAnimeIds.size || knownAnimeIds.has(segments[1]))
      && (segments[3] === 'dub' || segments[3] === 'sub');
  }
  return false;
}

try {
  await build({
    absWorkingDir: repoRoot,
    entryPoints: ['src/services/mediaService.ts'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    outfile: bundlePath,
    logLevel: 'silent',
  });

  const catalogModule = await import(pathToFileURL(bundlePath).href);
  const catalog = catalogModule.CATALOG;
  const getServersForItem = catalogModule.getServersForItem;

  if (!Array.isArray(catalog) || catalog.length === 0) {
    addIssue('CATALOG is empty or was not exported as an array');
  }

  const itemIds = new Set();
  const tmdbIds = new Map();

  for (const item of catalog ?? []) {
    const label = item?.title || item?.id || '<unknown item>';
    if (!item?.id) addIssue(`${label}: missing catalog id`);
    if (itemIds.has(item.id)) addIssue(`${label}: duplicate catalog id ${item.id}`);
    itemIds.add(item.id);

    if (!item?.title) addIssue(`${label}: missing title`);
    if (!item?.kind) addIssue(`${label}: missing kind`);
    if (!item?.poster) addIssue(`${label}: missing poster URL`);
    if (!item?.backdrop) addIssue(`${label}: missing backdrop URL`);
    const isMovieLike = item?.kind === 'Movie' || (item?.kind === 'Anime' && !item?.seasons?.length);
    if (isMovieLike && !item?.tmdbId) addIssue(`${label}: movie is missing TMDB id`);

    if (item?.tmdbId) {
      const previous = tmdbIds.get(item.tmdbId);
      if (previous && previous !== item.id) {
        addWarning(`${label}: TMDB id ${item.tmdbId} is also used by ${previous} (intentional alias or duplicate card)`);
      }
      tmdbIds.set(item.tmdbId, item.id);
    }

    if (isMovieLike) {
      const servers = getServersForItem(item);
      if (item.status !== 'offline' && servers.length === 0) {
        addIssue(`${label}: playable movie has no server`);
      }
      for (const server of servers) {
        const url = getServerUrl(server, item);
        if (!url || !routeLooksSafe(url, item, { episodeNumber: 1 })) {
          addIssue(`${label}: invalid movie server route ${url || '<empty>'}`);
        }
      }
      continue;
    }

    if (!Array.isArray(item?.seasons) || item.seasons.length === 0) {
      addIssue(`${label}: series has no seasons`);
      continue;
    }

    const seasonNumbers = new Set();
    for (const season of item.seasons) {
      const seasonLabel = `${label} S${season?.seasonNumber ?? '?'}`;
      if (seasonNumbers.has(season?.seasonNumber)) {
        addIssue(`${label}: duplicate season ${season?.seasonNumber}`);
      }
      seasonNumbers.add(season?.seasonNumber);

      if (!Array.isArray(season?.episodes) || season.episodes.length === 0) {
        addIssue(`${seasonLabel}: no episodes`);
        continue;
      }

      const episodeNumbers = new Set();
      season.episodes.forEach((episode, index) => {
        const episodeLabel = `${seasonLabel} E${episode?.episodeNumber ?? index + 1}`;
        if (episodeNumbers.has(episode?.episodeNumber)) {
          addIssue(`${label}: duplicate episode ${episode?.episodeNumber} in season ${season.seasonNumber}`);
        }
        episodeNumbers.add(episode?.episodeNumber);

        if (episode?.episodeNumber !== index + 1) {
          addIssue(`${label}: season ${season.seasonNumber} is not contiguous at index ${index + 1}`);
        }
        if (!episode?.title) addIssue(`${episodeLabel}: missing episode title`);

        const servers = getServersForItem(item, season.seasonNumber, episode.episodeNumber);
        const exempt = item.status === 'offline' || episode.playbackAvailable === false;
        if (!exempt && servers.length === 0) {
          addIssue(`${episodeLabel}: playable episode has no server`);
        }
        for (const server of servers) {
          const url = getServerUrl(server, item, season.seasonNumber, episode.episodeNumber);
          if (!url || !routeLooksSafe(url, item, episode)) {
            addIssue(`${episodeLabel}: invalid server route ${url || '<empty>'}`);
          }
        }
      });
    }
  }

  if (issues.length > 0) {
    console.error(`Catalog contract audit failed with ${issues.length} issue(s):`);
    for (const issue of issues.slice(0, 60)) console.error(`- ${issue}`);
    if (issues.length > 60) console.error(`- ... ${issues.length - 60} more`);
    process.exitCode = 1;
  } else {
    const episodeCount = catalog.reduce(
      (total, item) => total + (item.seasons ?? []).reduce((seasonTotal, season) => seasonTotal + (season.episodes?.length ?? 0), 0),
      0,
    );
    console.log(`Catalog contract audit passed: ${catalog.length} titles, ${episodeCount} episodes, ${tmdbIds.size} unique TMDB ids.`);
    if (warnings.length > 0) {
      console.warn(`Catalog audit notes (${warnings.length}):`);
      for (const warning of warnings.slice(0, 20)) console.warn(`- ${warning}`);
      if (warnings.length > 20) console.warn(`- ... ${warnings.length - 20} more`);
    }
  }
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
