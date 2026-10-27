import { build } from 'esbuild';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '..');
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'viewmaxxing-watch-provider-'));
const bundlePath = path.join(tempRoot, 'watchAvailabilityService.mjs');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

const apiSource = await readFile(path.join(repoRoot, 'functions/api/watch-providers.ts'), 'utf8');
for (const marker of [
  'const TMDB_PROXY_BASE',
  'safeTmdbUrl',
  'provider_name',
  "source: 'TMDB / JustWatch availability'",
  "candidate.hostname === 'www.themoviedb.org'",
  "candidate.hostname === 'themoviedb.org'",
  'return json({ error: \'A valid TMDB id is required.\' }, 400)',
]) {
  assert(apiSource.includes(marker), `watch-provider API is missing ${marker}`);
}
assert(!apiSource.includes('streamUrl') && !apiSource.includes('directUrl'), 'availability API must not expose direct stream URLs');

try {
  await build({
    absWorkingDir: repoRoot,
    entryPoints: ['src/services/watchAvailabilityService.ts'],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: bundlePath,
    logLevel: 'silent',
  });

  let fetchCalls = 0;
  globalThis.fetch = async (requestUrl) => {
    fetchCalls += 1;
    assert(String(requestUrl).includes('/api/watch-providers?'), 'service must use the same-origin watch-provider endpoint');
    assert(String(requestUrl).includes('kind=movie'), 'movie lookup must use movie kind');
    assert(String(requestUrl).includes('region=US'), 'lookup must normalize the region');
    return jsonResponse(200, {
      tmdbId: '693134',
      kind: 'movie',
      region: 'US',
      tmdbUrl: 'https://www.themoviedb.org/movie/693134-dune-part-two/watch?locale=US',
      groups: [
        { key: 'flatrate', label: 'Included with subscription', providers: [{ id: 8, name: 'Netflix', logoUrl: null }] },
        { key: 'unknown', label: 'Unsafe group', providers: [{ id: 9, name: 'Ignored', logoUrl: null }] },
      ],
      source: 'TMDB / JustWatch availability',
    });
  };

  const module = await import(pathToFileURL(bundlePath).href);
  const item = { id: 'contract', tmdbId: '693134', kind: 'Movie' };
  const availability = await module.fetchOfficialWatchAvailability(item, 'us');
  assert(fetchCalls === 1, 'a valid title should make one availability request');
  assert(availability?.kind === 'movie' && availability.region === 'US', 'availability response should preserve normalized identity');
  assert(availability.groups.length === 1 && availability.groups[0].providers[0].name === 'Netflix', 'unknown availability groups must be filtered');

  await module.fetchOfficialWatchAvailability({ ...item, tmdbId: undefined });
  assert(fetchCalls === 1, 'a title without a TMDB id must not make a lookup');

  console.log('Watch-provider contract passed: official availability is validated, normalized, attributed, and never exposed as direct playback.');
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
