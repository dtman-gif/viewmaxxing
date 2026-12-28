import { build } from 'esbuild';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '..');
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'viewmaxxing-catalog-'));
const bundlePath = path.join(tempRoot, 'mediaService.mjs');

const issues = [];
const warnings = [];
const VALID_EPISODE_AUDIO = new Set(['dub', 'sub']);
const addIssue = (message) => issues.push(message);
const addWarning = (message) => warnings.push(message);

let admissionBaseline;
try {
  admissionBaseline = JSON.parse(await readFile(
    path.join(repoRoot, 'scripts', 'catalog_admission_baseline.json'),
    'utf8',
  ));
} catch (error) {
  addIssue(`catalog admission baseline could not be read: ${error instanceof Error ? error.message : String(error)}`);
  admissionBaseline = { version: 0, titles: [], seasonEpisodeMax: {} };
}

const baselineTitles = new Set(
  Array.isArray(admissionBaseline.titles)
    ? admissionBaseline.titles.filter(title => typeof title === 'string')
    : [],
);
const baselineSeasonEpisodeMax = admissionBaseline.seasonEpisodeMax && typeof admissionBaseline.seasonEpisodeMax === 'object'
  ? admissionBaseline.seasonEpisodeMax
  : {};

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

function checkAnimeAudioOrder(label, servers) {
  const dubIndex = servers.findIndex(server => server?.audio === 'dub');
  const subIndex = servers.findIndex(server => server?.audio === 'sub');
  if (dubIndex >= 0 && subIndex >= 0 && dubIndex > subIndex) {
    addIssue(`${label}: English dub route must be listed before Japanese/subtitle route`);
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
  const deduplicateMediaItems = catalogModule.deduplicateMediaItems;
  const searchCatalog = catalogModule.searchCatalog;

  const mediaServiceSource = await readFile(path.join(repoRoot, 'src/services/mediaService.ts'), 'utf8');
  if (/item\.id\s*===\s*['"]solo-leveling['"]\s*&&\s*season\s*===\s*1\s*&&\s*episode\s*===\s*1/.test(mediaServiceSource)) {
    addIssue('Solo Leveling S1E1 must not use a title-specific playback exception; anime route availability must stay episode-evidence driven');
  }

  if (!Array.isArray(catalog) || catalog.length === 0) {
    addIssue('CATALOG is empty or was not exported as an array');
  }

  if (typeof deduplicateMediaItems !== 'function') {
    addIssue('catalog identity deduplication helper is not exported');
  } else {
    const liveRankingItems = (catalog ?? []).filter(item => item?.catalogOrigin === 'live');
    const mergedCatalog = deduplicateMediaItems([...(catalog ?? []), ...liveRankingItems]);
    if (mergedCatalog.length !== (catalog ?? []).length) {
      addIssue('catalog identity deduplication does not collapse live ranking copies to one visible card');
    }
  }

  if (typeof searchCatalog !== 'function') {
    addIssue('catalog search helper is not exported');
  } else {
    const publicIds = new Set(searchCatalog('', 'All').map(item => item.id));
    for (const item of catalog ?? []) {
      if (!item?.searchOnly) continue;
      if (publicIds.has(item.id)) {
        addIssue(`${item.title}: search-only candidate appears in the empty/public catalog`);
      }
      if (!searchCatalog(item.title, 'All').some(match => match.id === item.id)) {
        addIssue(`${item.title}: search-only candidate cannot be found by its exact title`);
      }
      if (searchCatalog(item.genres?.[0] || 'Adult Parody', 'All').some(match => match.id === item.id)) {
        addIssue(`${item.title}: search-only candidate is exposed by a genre-only query`);
      }
    }
  }

  const itemIds = new Set();
  const tmdbIds = new Map();

  for (const item of catalog ?? []) {
    const label = item?.title || item?.id || '<unknown item>';
    const isNewTitle = !baselineTitles.has(item?.id);
    const isPending = item?.catalogOrigin === 'pending';
    const isSearchOnly = item?.searchOnly === true;
    if (isNewTitle && !isPending) {
      addIssue(`${label}: new catalog title must remain catalogOrigin=pending until strict native playback proof is recorded and the admission baseline is updated`);
    }
    if (!isNewTitle && isPending) {
      addIssue(`${label}: existing admitted title cannot be marked pending; use the explicit unavailable/status path for a known title`);
    }
    if (isSearchOnly && !isPending) {
      addIssue(`${label}: search-only catalog candidates must remain catalogOrigin=pending`);
    }
    if (isSearchOnly && item?.seasons?.length) {
      addIssue(`${label}: search-only candidates must not expose episode metadata before admission`);
    }
    if (!item?.id) addIssue(`${label}: missing catalog id`);
    if (itemIds.has(item.id)) addIssue(`${label}: duplicate catalog id ${item.id}`);
    itemIds.add(item.id);

    if (!item?.title) addIssue(`${label}: missing title`);
    if (!item?.kind) addIssue(`${label}: missing kind`);
    if (!item?.poster) addIssue(`${label}: missing poster URL`);
    if (!item?.backdrop) addIssue(`${label}: missing backdrop URL`);
    if (item?.providerYearAliases !== undefined) {
      const aliases = item.providerYearAliases;
      if (!Array.isArray(aliases) || aliases.length === 0) {
        addIssue(`${label}: providerYearAliases must be a non-empty array when present`);
      } else if (aliases.some(year => !Number.isInteger(year) || year < 1800 || year > 2200)) {
        addIssue(`${label}: providerYearAliases contains an invalid year`);
      } else if (aliases.includes(item.year)) {
        addIssue(`${label}: providerYearAliases repeats the canonical catalog year`);
      }
    }
    const isMovieLike = item?.kind === 'Movie' || (item?.kind === 'Anime' && !item?.seasons?.length);
    if (isMovieLike && !item?.tmdbId && !isSearchOnly) addIssue(`${label}: movie is missing TMDB id`);

    if (item?.tmdbId) {
      const previous = tmdbIds.get(item.tmdbId);
      if (previous && previous !== item.id) {
        addIssue(`${label}: duplicate visible TMDB id ${item.tmdbId} is also used by ${previous}; add an alias target or keep one canonical card`);
      }
      tmdbIds.set(item.tmdbId, item.id);
    }

    if (isMovieLike) {
      const servers = getServersForItem(item);
      if (isSearchOnly && servers.length > 0) {
        addIssue(`${label}: search-only candidate must not expose a playback server`);
      }
      if (item.kind === 'Anime' && servers.length > 0) checkAnimeAudioOrder(label, servers);
      if (isPending && servers.length > 0) {
        addIssue(`${label}: pending catalog title must not expose a playback server`);
      }
      if (item.status !== 'offline' && !isPending && servers.length === 0) {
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
    let animeAudioOrderChecked = false;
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
        const baselineSeasons = baselineSeasonEpisodeMax[item.id] && typeof baselineSeasonEpisodeMax[item.id] === 'object'
          ? baselineSeasonEpisodeMax[item.id]
          : {};
        const baselineMaxEpisode = Number(baselineSeasons[String(season?.seasonNumber)] || 0);
        const isNewEpisode = isNewTitle
          || !Object.prototype.hasOwnProperty.call(baselineSeasons, String(season?.seasonNumber))
          || Number(episode?.episodeNumber) > baselineMaxEpisode;
        if (isNewEpisode && episode?.playbackAvailable !== false) {
          addIssue(`${episodeLabel}: newly added episode must set playbackAvailable=false until strict route and native canary proof update the admission baseline`);
        }
        if (isPending && episode?.playbackAvailable !== false) {
          addIssue(`${episodeLabel}: pending catalog title episodes must remain playbackAvailable=false`);
        }
        if (episodeNumbers.has(episode?.episodeNumber)) {
          addIssue(`${label}: duplicate episode ${episode?.episodeNumber} in season ${season.seasonNumber}`);
        }
        episodeNumbers.add(episode?.episodeNumber);

        if (episode?.episodeNumber !== index + 1) {
          addIssue(`${label}: season ${season.seasonNumber} is not contiguous at index ${index + 1}`);
        }
        if (!episode?.title) addIssue(`${episodeLabel}: missing episode title`);

        if (episode?.verifiedAudio !== undefined) {
          if (item.kind !== 'Anime') {
            addIssue(`${episodeLabel}: verifiedAudio is only valid for Anime episodes`);
          } else if (!Array.isArray(episode.verifiedAudio) || episode.verifiedAudio.length === 0) {
            addIssue(`${episodeLabel}: verifiedAudio must be a non-empty dub/sub array when present`);
          } else if (
            episode.verifiedAudio.some(audio => !VALID_EPISODE_AUDIO.has(audio))
            || new Set(episode.verifiedAudio).size !== episode.verifiedAudio.length
          ) {
            addIssue(`${episodeLabel}: verifiedAudio contains an invalid or duplicate audio track`);
          }
          if (episode.playbackAvailable === false) {
            addIssue(`${episodeLabel}: verifiedAudio cannot be set while playbackAvailable is false`);
          }
        }

        const servers = getServersForItem(item, season.seasonNumber, episode.episodeNumber);
        if (item.kind === 'Anime' && !animeAudioOrderChecked && servers.length > 0) {
          checkAnimeAudioOrder(label, servers);
          animeAudioOrderChecked = true;
        }
        const exempt = item.status === 'offline' || isPending || episode.playbackAvailable === false;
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
    console.log(`Catalog contract audit passed: ${catalog.length} titles, ${episodeCount} episodes, ${tmdbIds.size} unique TMDB ids; admission baseline covers ${baselineTitles.size} titles.`);
    if (warnings.length > 0) {
      console.warn(`Catalog audit notes (${warnings.length}):`);
      for (const warning of warnings.slice(0, 20)) console.warn(`- ${warning}`);
      if (warnings.length > 20) console.warn(`- ... ${warnings.length - 20} more`);
    }
  }
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
