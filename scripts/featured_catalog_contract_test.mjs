import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '..');
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'viewmaxxing-featured-'));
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

  const { getFeaturedItems } = await import(pathToFileURL(bundlePath).href);
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  const movieSets = [0, 1, 2].map(rotation => (
    getFeaturedItems('Movies', rotation * weekMs).map(item => item.id)
  ));

  for (const [index, ids] of movieSets.entries()) {
    assert.equal(ids.length, 6, `movie rotation ${index + 1} should expose six route-backed titles`);
    assert.equal(new Set(ids).size, ids.length, `movie rotation ${index + 1} contains a duplicate`);
  }
  assert.equal(new Set(movieSets.map(ids => ids.join('|'))).size, movieSets.length, 'movie rotations should differ across weeks');

  const tvIds = getFeaturedItems('TV Shows', 0).map(item => item.id);
  const tvIdsLater = getFeaturedItems('TV Shows', 2 * weekMs).map(item => item.id);
  assert.deepEqual(tvIdsLater, tvIds, 'TV Featured order should remain stable');
  assert.ok(tvIds.includes('rick-and-morty'), 'Rick and Morty must remain in TV Featured');

  const animeIds = getFeaturedItems('Anime', 0).map(item => item.id);
  assert.deepEqual(
    getFeaturedItems('Anime', 2 * weekMs).map(item => item.id),
    animeIds,
    'Anime Featured order should remain stable',
  );

  const allNonMovieIds = getFeaturedItems('All', 0)
    .filter(item => item.kind !== 'Movie')
    .map(item => item.id);
  const allNonMovieIdsLater = getFeaturedItems('All', 2 * weekMs)
    .filter(item => item.kind !== 'Movie')
    .map(item => item.id);
  assert.deepEqual(allNonMovieIdsLater, allNonMovieIds, 'All Featured should rotate only its movie slots');
  assert.ok(allNonMovieIds.includes('rick-and-morty'), 'Rick and Morty must remain in All Featured');

  console.log(`Featured catalog contract passed: ${movieSets.length} movie rotations; TV, Anime, and All non-movie order are stable.`);
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
