import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '..');
const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const ANILIST_QUERY = `
  query ($id: Int!) {
    Media(id: $id, type: ANIME) {
      id
      title { romaji english native userPreferred }
      status
      episodes
      startDate { year month day }
      nextAiringEpisode { episode airingAt timeUntilAiring }
      airedSchedule: airingSchedule(notYetAired: false, perPage: 100) {
        nodes { episode airingAt }
      }
      upcomingSchedule: airingSchedule(notYetAired: true, perPage: 100) {
        nodes { episode airingAt }
      }
    }
  }
`;

function parseArgs(argv) {
  const options = {
    itemId: '',
    season: 0,
    anilistId: '',
    timeoutMs: 15000,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === '--item' && next) options.itemId = next;
    else if (arg === '--season' && next) options.season = Number(next);
    else if (arg === '--anilist-id' && next) options.anilistId = next;
    else if (arg === '--timeout-ms' && next) options.timeoutMs = Math.max(1000, Math.min(60000, Number(next) || 15000));
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/airing_catalog_admission.mjs --item <catalog-id> --season <number> [--anilist-id <id>]');
      console.log('Checks released episode numbers against AniList without probing playback providers.');
      process.exit(0);
    }
  }
  if (!options.itemId) throw new Error('Airing admission requires --item <catalog-id>.');
  if (!Number.isInteger(options.season) || options.season < 1) {
    throw new Error('Airing admission requires a positive integer --season.');
  }
  return options;
}

export async function loadCatalog() {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'viewmaxxing-airing-'));
  const bundlePath = path.join(tempRoot, 'mediaService.mjs');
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
    return catalogModule.CATALOG;
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
}

export function formatAiringTime(epochSeconds) {
  if (!Number.isFinite(epochSeconds)) return 'unknown';
  return new Date(epochSeconds * 1000).toISOString();
}

function titleLabel(media) {
  return media?.title?.english || media?.title?.romaji || media?.title?.userPreferred || media?.title?.native || 'Unknown anime';
}

export async function queryAniList(id, timeoutMs) {
  const response = await fetch(ANILIST_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ query: ANILIST_QUERY, variables: { id: Number(id) } }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`AniList returned HTTP ${response.status}.`);
  const payload = await response.json();
  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    throw new Error(`AniList query failed: ${payload.errors.map(error => error.message).join('; ')}`);
  }
  if (!payload.data?.Media) throw new Error(`AniList has no anime with id ${id}.`);
  return payload.data.Media;
}

export function getReleasedEpisodeNumbers(media, nowMs) {
  const nodes = [
    ...(media.airedSchedule?.nodes ?? []),
    ...(media.upcomingSchedule?.nodes ?? []),
  ];
  const released = new Set(
    nodes
      .filter(node => Number.isInteger(node?.episode) && Number.isFinite(node?.airingAt))
      .filter(node => node.airingAt * 1000 <= nowMs)
      .map(node => node.episode),
  );

  if (released.size > 0) return [...released].sort((left, right) => left - right);
  if (media.status === 'FINISHED' && Number.isInteger(media.episodes) && media.episodes > 0) {
    return Array.from({ length: media.episodes }, (_, index) => index + 1);
  }
  return [];
}

export function compareEpisodeNumbers(catalogEpisodes, releasedEpisodes) {
  const catalogNumbers = catalogEpisodes.map(episode => episode.episodeNumber).sort((left, right) => left - right);
  const releasedSet = new Set(releasedEpisodes);
  const catalogSet = new Set(catalogNumbers);
  const missingFromCatalog = releasedEpisodes.filter(number => !catalogSet.has(number));
  const unreleasedInCatalog = catalogNumbers.filter(number => !releasedSet.has(number));
  const duplicateCatalogNumbers = catalogNumbers.filter((number, index) => index > 0 && catalogNumbers[index - 1] === number);
  return { catalogNumbers, missingFromCatalog, unreleasedInCatalog, duplicateCatalogNumbers };
}

export async function inspectAiringCatalog({
  catalog,
  itemId,
  season: seasonNumber,
  anilistId = '',
  timeoutMs = 15000,
  nowMs = Date.now(),
} = {}) {
  if (!itemId) throw new Error('Airing admission requires --item <catalog-id>.');
  if (!Number.isInteger(seasonNumber) || seasonNumber < 1) {
    throw new Error('Airing admission requires a positive integer --season.');
  }

  const catalogSource = catalog || await loadCatalog();
  const item = catalogSource.find(candidate => candidate?.id === itemId);
  if (!item) throw new Error(`Catalog item not found: ${itemId}`);
  const season = item.seasons?.find(candidate => candidate.seasonNumber === seasonNumber);
  if (!season) throw new Error(`${item.title} has no catalog season ${seasonNumber}.`);

  const configuredAniListId = item.anilistSeasonIds?.[seasonNumber];
  const resolvedAniListId = anilistId || configuredAniListId;
  if (!resolvedAniListId) throw new Error(`${item.title} S${seasonNumber} has no AniList season identity.`);
  if (anilistId && configuredAniListId && anilistId !== configuredAniListId) {
    throw new Error(`${item.title} S${seasonNumber} is configured for AniList ${configuredAniListId}, not ${anilistId}.`);
  }

  const media = await queryAniList(resolvedAniListId, timeoutMs);
  const releasedEpisodes = getReleasedEpisodeNumbers(media, nowMs);
  const comparison = compareEpisodeNumbers(season.episodes ?? [], releasedEpisodes);
  const violations = [];
  if (releasedEpisodes.length === 0) {
    violations.push(`${titleLabel(media)} has no released episode schedule to admit yet.`);
  }
  if (comparison.missingFromCatalog.length > 0) {
    violations.push(`${item.title} S${seasonNumber} is missing released episodes: ${comparison.missingFromCatalog.join(', ')}.`);
  }
  if (comparison.unreleasedInCatalog.length > 0) {
    violations.push(`${item.title} S${seasonNumber} exposes unreleased episodes: ${comparison.unreleasedInCatalog.join(', ')}.`);
  }
  if (comparison.duplicateCatalogNumbers.length > 0) {
    violations.push(`${item.title} S${seasonNumber} repeats episode numbers: ${comparison.duplicateCatalogNumbers.join(', ')}.`);
  }

  const next = media.nextAiringEpisode;
  const quarantinedEpisodes = season.episodes
    .filter(episode => episode.playbackAvailable === false)
    .map(episode => episode.episodeNumber);
  return {
    itemId,
    title: item.title,
    season: seasonNumber,
    anilistId: String(media.id),
    anilistTitle: titleLabel(media),
    status: media.status || 'UNKNOWN',
    plannedEpisodes: Number.isInteger(media.episodes) ? media.episodes : null,
    releasedEpisodes,
    catalogEpisodes: comparison.catalogNumbers,
    missingFromCatalog: comparison.missingFromCatalog,
    unreleasedInCatalog: comparison.unreleasedInCatalog,
    duplicateCatalogNumbers: comparison.duplicateCatalogNumbers,
    quarantinedEpisodes,
    nextAiringEpisode: next?.episode && next?.airingAt
      ? { episode: next.episode, airingAt: formatAiringTime(next.airingAt) }
      : null,
    checkedAt: new Date(nowMs).toISOString(),
    passed: violations.length === 0,
    violations,
  };
}

function admissionError(result) {
  return result.violations.join(' ');
}

function printAdmissionResult(result) {
  console.log(`Airing catalog admission passed: ${result.title} S${result.season} -> AniList ${result.anilistId} (${result.anilistTitle}).`);
  console.log(`Released episodes: ${result.releasedEpisodes.join(', ')}. Catalog episodes: ${result.catalogEpisodes.join(', ')}.`);
  if (result.plannedEpisodes !== null) console.log(`AniList planned episode count: ${result.plannedEpisodes}.`);
  if (result.nextAiringEpisode) {
    console.log(`Next scheduled episode: ${result.nextAiringEpisode.episode} at ${result.nextAiringEpisode.airingAt}.`);
  }
  if (result.quarantinedEpisodes.length > 0) {
    console.log(`Playback quarantine remains explicit for catalog episodes: ${result.quarantinedEpisodes.join(', ')}.`);
  }
  console.log('Metadata admission does not certify a provider route; strict identity/media/duration and native playhead checks remain required.');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const result = await inspectAiringCatalog({
    itemId: options.itemId,
    season: options.season,
    anilistId: options.anilistId,
    timeoutMs: options.timeoutMs,
  });
  if (!result.passed) throw new Error(admissionError(result));
  printAdmissionResult(result);
}

const invokedDirectly = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  try {
    await main();
  } catch (error) {
    console.error(`Airing catalog admission failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
