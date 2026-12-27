import { build } from 'esbuild';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '..');
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'viewmaxxing-safeguard-'));
const bundlePath = path.join(tempRoot, 'providerHealthService.mjs');
const mediaBundlePath = path.join(tempRoot, 'mediaService.mjs');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

try {
  await build({
    absWorkingDir: repoRoot,
    entryPoints: ['src/services/providerHealthService.ts'],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: bundlePath,
    logLevel: 'silent',
  });
  await build({
    absWorkingDir: repoRoot,
    entryPoints: ['src/services/mediaService.ts'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    outfile: mediaBundlePath,
    logLevel: 'silent',
  });

  const healthModule = await import(pathToFileURL(bundlePath).href);
  const mediaModule = await import(pathToFileURL(mediaBundlePath).href);
  const statusBundlePath = path.join(tempRoot, 'playbackStatusService.mjs');
  await build({
    absWorkingDir: repoRoot,
    entryPoints: ['src/services/playbackStatusService.ts'],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: statusBundlePath,
    logLevel: 'silent',
  });
  const status = await import(pathToFileURL(statusBundlePath).href);
  let storageReads = 0;
  const savedStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem() { storageReads++; return '{}'; } },
  });
  try {
    const report = status.getPlaybackReport(mediaModule.CATALOG);
    assert(report.titleCount === mediaModule.CATALOG.length, 'catalog playback report must contain every title');
    assert(storageReads <= 2, 'catalog playback report must parse local evidence once, not once per episode');
  } finally {
    if (savedStorage) Object.defineProperty(globalThis, 'localStorage', savedStorage);
    else delete globalThis.localStorage;
  }
  for (const [query, id] of [
    ['Black Clover Season 5', 'black-clover-series'],
    ['Snowfall Season 2', 'snowfall'],
    ['Blue Lock S2', 'blue-lock'],
  ]) {
    assert(mediaModule.searchCatalog(query).some(item => item.id === id), `Season search failed: ${query}`);
  }

  const {
    getProviderHealthReason,
    getProviderHealthState,
    getProviderPlaybackGate,
    getProviderRouteDetail,
    parseProviderHealth,
  } = healthModule;
  const providerRows = ['lamda', 'prime', 'moviebox', 'videasy', 'zeta', 'catflix']
    .map((id, index) => index < 2
      ? { id, ok: false, status: 403, detail: 'rate limited' }
      : {
        id,
        ok: false,
        status: 0,
        detail: 'Probe suppressed after two shared-upstream rate-limit responses.',
        probeSuppressed: true,
      });
  const incidentPayload = {
    service: 'viewmaxxing',
    status: 'down',
    alertLevel: 'page',
    checkedAt: new Date().toISOString(),
    canary: { key: 'contract', title: 'Contract canary', season: 1, episode: 1 },
    legacyStatus: 'down',
    approvedFallback: null,
    routeCoverage: {
      approved: 0,
      total: 6,
      providers: [],
      failureDomains: { approved: [], total: ['vidnest-resolver-egress'] },
    },
    probe: {
      strategy: 'shared-upstream-bounded',
      attempted: 2,
      suppressed: 4,
      sharedRateLimitObserved: true,
    },
    incident: {
      scope: 'provider-network',
      reason: 'rate_limited',
      retryAfterSeconds: 20,
      fingerprint: 'provider-network:rate_limited:vidnest-resolver-egress',
      failureDomain: 'vidnest-resolver-egress',
      observedProviderCount: 6,
    },
    policy: {
      version: 1,
      disabledProviders: [],
      playbackMode: 'normal',
      reason: null,
      updatedAt: null,
      expiresAt: null,
    },
    userTelemetry: { status: 'quiet', observedAttempts: 0, observedFailures: 0, failureRate: null },
    providers: providerRows,
  };

  const incidentGate = getProviderPlaybackGate(parseProviderHealth(incidentPayload));
  assert(incidentGate.mode === 'browse-only', '0/6 provider-network incident must close new playback');
  const incidentSnapshot = parseProviderHealth(incidentPayload);
  assert(incidentSnapshot.probe?.suppressed === 4, 'health must preserve suppressed shared-edge probes');
  assert(getProviderRouteDetail(incidentSnapshot.providers[2]).includes('suppressed'), 'UI route detail must explain suppressed probes');

  const pausedPayload = {
    ...incidentPayload,
    status: 'healthy',
    alertLevel: 'none',
    routeCoverage: {
      approved: 6,
      total: 6,
      providers: providerRows.map(provider => provider.id),
      failureDomains: { approved: ['vidnest-resolver-egress'], total: ['vidnest-resolver-egress'] },
    },
    providers: providerRows.map(provider => ({ ...provider, ok: true, status: 200 })),
    incident: {
      scope: 'none',
      reason: null,
      retryAfterSeconds: null,
      fingerprint: null,
      failureDomain: null,
      observedProviderCount: 0,
    },
    policy: { ...incidentPayload.policy, playbackMode: 'browse-only', reason: 'Maintenance pause.' },
  };
  const policyGate = getProviderPlaybackGate(parseProviderHealth(pausedPayload));
  assert(policyGate.mode === 'browse-only', 'remote browse-only policy must close new playback');

  const healthyPayload = {
    ...pausedPayload,
    policy: { ...pausedPayload.policy, playbackMode: 'normal', reason: null },
  };
  const healthyGate = getProviderPlaybackGate(parseProviderHealth(healthyPayload));
  assert(healthyGate.mode === 'open', 'healthy approved routes must reopen playback');
  const partialSnapshot = parseProviderHealth({
    ...healthyPayload,
    alertLevel: 'observe',
    approvedFallback: 'moviebox',
    routeCoverage: {
      approved: 2,
      total: 6,
      providers: ['moviebox', 'videasy'],
      failureDomains: { approved: ['vidnest-resolver-egress'], total: ['vidnest-resolver-egress'] },
    },
    providers: providerRows.map((provider, index) => ({
      ...provider,
      ok: index < 2,
      status: index < 2 ? 200 : 403,
    })),
  });
  assert(getProviderHealthState(partialSnapshot) === 'limited', 'partial route coverage must remain visibly limited');
  assert(getProviderPlaybackGate(partialSnapshot).mode === 'limited', 'partial route coverage must not look like a full recovery');
  const healthySnapshot = parseProviderHealth({
    ...healthyPayload,
    canary: { key: 'movie-contract', title: 'Dune: Part Two', kind: 'movie' },
    playbackProof: { status: 'unverified', scope: 'route-health' },
  });
  assert(healthySnapshot.canary.kind === 'movie', 'health must preserve the canary media kind');
  assert(healthySnapshot.playbackProof.status === 'unverified', 'route health must not claim native playback proof');
  assert(getProviderHealthReason(healthySnapshot).includes('native title identity'), 'healthy route copy must keep native proof distinct');
  assert(getProviderPlaybackGate(null).mode === 'open', 'missing health must remain advisory, not a permanent denial');

  const contractAnime = {
    id: 'contract-anime',
    title: 'Contract Anime',
    kind: 'Anime',
    poster: 'https://example.com/poster.jpg',
    backdrop: 'https://example.com/backdrop.jpg',
    year: 2026,
    synopsis: 'Contract fixture.',
    genres: ['Animation', 'Anime'],
    anilistSeasonIds: { 1: '195604' },
    seasons: [{
      seasonNumber: 1,
      title: 'Season 1',
      episodeCount: 1,
      episodes: [{
        id: 's1e1',
        seasonNumber: 1,
        episodeNumber: 1,
        title: 'Episode 1',
        verifiedAudio: ['sub'],
      }],
    }],
  };
  const { CATALOG, getAutomaticFallbackServer, getServersForItem, searchCatalog } = mediaModule;
  const providerPolicySource = await readFile(
    path.join(repoRoot, 'functions/_shared/providerPolicy.ts'),
    'utf8',
  );
  assert(
    /APPROVED_PROVIDER_IDS\s*=\s*\[[\s\S]*?["']flixhq["']/.test(providerPolicySource),
    'FlixHQ must remain present in the approved provider policy list',
  );
  const assertDynamicTvFlixRoute = (item, season, episode, tmdbId, label) => {
    const servers = item ? getServersForItem(item, season, episode) : [];
    const flixHq = servers.find(server => server.id === 'vidnest-flixhq');
    assert(
      flixHq?.getEmbedUrl(item, season, episode)
        === `https://vidnest.fun/tv/${tmdbId}/${season}/${episode}?server=flixhq`,
      `${label} must expose its dynamic FlixHQ TV route`,
    );
  };
  const snowfall = CATALOG.find(item => item.id === 'snowfall');
  assertDynamicTvFlixRoute(snowfall, 1, 1, '71694', 'Snowfall S01E01');
  assertDynamicTvFlixRoute(snowfall, 1, 2, '71694', 'Snowfall S01E02');
  const theOriginals = CATALOG.find(item => item.id === 'the-originals');
  assertDynamicTvFlixRoute(theOriginals, 2, 7, '46896', 'The Originals S02E07');
  const overlord = CATALOG.find(item => item.id === 'overlord-anime');
  const overlordServers = overlord ? getServersForItem(overlord, 1, 11) : [];
  assert(
    overlordServers.map(server => server.id).join(',') === 'vidnest-dub,vidnest-sub',
    'Overlord must use its verified anime audio routes instead of the legacy TMDB TV fallback',
  );
  assert(
    overlordServers[0]?.getEmbedUrl(overlord, 1, 11).includes('/anime/20832/11/dub'),
    'Overlord S01E11 must retain its AniList episode identity',
  );
  assert(!overlordServers.some(server => server.id === 'vidnest-flixhq'), 'Overlord must not silently cross from anime audio into FlixHQ TV playback');
  const subOnlyServers = getServersForItem(contractAnime, 1, 1);
  assert(subOnlyServers.length === 1 && subOnlyServers[0].audio === 'sub', 'episode-level audio certification must hide an unverified dub route');
  contractAnime.seasons[0].episodes[0].verifiedAudio = ['dub', 'sub'];
  const bothAudioServers = getServersForItem(contractAnime, 1, 1);
  assert(bothAudioServers.map(server => server.audio).join(',') === 'dub,sub', 'verified anime audio routes must retain English-dub-first ordering');
  assert(!getAutomaticFallbackServer(bothAudioServers, bothAudioServers[0], []), 'automatic recovery must not silently switch English dub to subtitles');

  const englishMovie = {
    id: 'contract-english-movie',
    title: 'Contract English Movie',
    kind: 'Movie',
    poster: 'https://example.com/poster.jpg',
    backdrop: 'https://example.com/backdrop.jpg',
    year: 2026,
    synopsis: 'Contract fixture.',
    genres: ['Action', 'English Dub'],
    tmdbId: '1000001',
  };
  const englishMovieServers = getServersForItem(englishMovie);
  assert(englishMovieServers.map(server => server.audio).join(',') === 'dub,original', 'English-priority movie routes must keep the dub route first and expose Blue VOD as the verified original fallback');
  assert(getAutomaticFallbackServer(englishMovieServers, englishMovieServers[0], [])?.id === 'vidnest-bluevod', 'English-priority movie recovery must be able to use Blue VOD after the dub route fails');
  assert(getAutomaticFallbackServer(englishMovieServers, englishMovieServers[1], [])?.id === 'vidnest-english', 'Blue VOD recovery must return to the same English-compatible movie route when it fails');

  const blackClover = CATALOG.find(item => item.id === 'black-clover-series');
  const blackCloverEpisode = blackClover?.seasons?.find(season => season.seasonNumber === 5)?.episodes[0];
  assert(blackClover && blackCloverEpisode, 'Black Clover Season 5 episode 1 must be present in the catalog fixture');
  blackCloverEpisode.playbackAvailable = true;
  const blackCloverServers = getServersForItem(blackClover, 5, 1);
  assert(blackCloverServers.map(server => server.audio).join(',') === 'dub,sub', 'Black Clover Season 5 must keep dub-first route ordering when admitted');
  assert(blackCloverServers[0].getEmbedUrl(blackClover, 5, 1).includes('/anime/195604/1/dub'), 'Black Clover Season 5 must use the new AniList identity');
  blackCloverEpisode.playbackAvailable = false;
  assert(searchCatalog('Black Clover Season 5').some(item => item.id === 'black-clover-series'), 'Black Clover Season 5 search must resolve to the unified franchise card');

  const fallTwo = CATALOG.find(item => item.id === 'fall-2-deadpoint-2026');
  assert(fallTwo?.tmdbId === '1101412', 'Fall 2: Deadpoint must be admitted with its canonical TMDB identity');
  const fallTwoServers = getServersForItem(fallTwo);
  assert(fallTwoServers.map(server => server.id).join(',') === 'vidnest-movie-delta,vidnest-bluevod', 'Fall 2 must prefer its verified Delta route and retain Blue VOD as the automatic fallback');
  assert(getAutomaticFallbackServer(fallTwoServers, fallTwoServers[0], [])?.id === 'vidnest-bluevod', 'Fall 2 must recover to Blue VOD when Delta fails');

  const buddy = CATALOG.find(item => item.id === 'buddy-2026');
  assert(buddy?.tmdbId === '1514026', 'Buddy must retain its canonical TMDB identity');
  const buddyServers = getServersForItem(buddy);
  assert(buddyServers[0]?.id === 'vidnest-bluevod', 'Buddy must retain the clean Blue VOD route as its quality-first route');
  assert(getAutomaticFallbackServer(buddyServers, buddyServers[0], [])?.id === 'vidnest-standard', 'Buddy must retain a standard original route after Blue VOD fails');

  const suicideSquad = CATALOG.find(item => item.id === 'suicide-squad-isekai');
  assert(suicideSquad?.tmdbId === '229926', 'Suicide Squad ISEKAI must retain its canonical TMDB identity');
  assert(suicideSquad?.anilistSeasonIds?.[1] === '166710', 'Suicide Squad ISEKAI must retain its canonical AniList identity');
  assert(mediaModule.DIGGYS_ANIME_FAVORITES_ORDER.includes('suicide-squad-isekai'), 'Suicide Squad ISEKAI must appear in the Anime Diggy\'s Favorites order');
  const suicideSquadServers = getServersForItem(suicideSquad, 1, 1);
  assert(suicideSquadServers.map(server => server.audio).join(',') === 'dub,sub', 'Suicide Squad ISEKAI must keep English dub ahead of subtitles');
  assert(suicideSquadServers[0].getEmbedUrl(suicideSquad, 1, 1).includes('/anime/166710/1/dub'), 'Suicide Squad ISEKAI must use its verified English-dub AniList route');

  console.log('Playback safeguard contract passed: provider outage, remote pause, recovery, missing-health, per-audio certification, title-specific movie failover, and admitted anime identities remain distinct.');
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
