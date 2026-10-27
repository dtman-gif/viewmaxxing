import { readFile } from 'node:fs/promises';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..');
const source = await readFile(path.join(repoRoot, 'scripts', 'catalog_candidate_validate.mjs'), 'utf8');
const { validateCatalogCandidate } = await import('./catalog_candidate_validate.mjs');
const failures = [];
const required = [
  'catalogOrigin',
  'playbackAvailable',
  'identityVerified',
  'nativeMedia',
  'durationSeconds',
  'playheadSeconds',
  'verifiedAudio',
  "['dub', 'sub']",
  'VIDNEST_PROVIDERS',
  'fresh',
  'promote',
];

for (const marker of required) {
  if (!source.includes(marker)) failures.push(`missing ${marker}`);
}
if (source.includes('writeFile(') || source.includes('rm(')) failures.push('candidate validator must not mutate catalog files');

const now = Date.now();
const pendingMovie = {
  title: {
    id: 'pending-movie',
    title: 'Pending Movie',
    kind: 'Movie',
    catalogOrigin: 'pending',
    poster: 'https://cdn.test/pending-movie-poster.jpg',
    backdrop: 'https://cdn.test/pending-movie-backdrop.jpg',
    tmdbId: 101,
  },
};
if (!validateCatalogCandidate(pendingMovie, { now }).ok) failures.push('pending candidate should remain admissible without playback proof');

const originalAudioMovie = {
  promote: true,
  title: { ...pendingMovie.title, id: 'original-audio-series', title: 'Original Audio Series', kind: 'Series' },
  nativeProof: [{
    scope: 'title',
    provider: 'vidnest-standard',
    audio: 'original',
    checkedAt: new Date(now).toISOString(),
    identityVerified: true,
    nativeMedia: true,
    durationSeconds: 1800,
    playheadSeconds: 8,
    title: 'Original Audio Series',
  }],
};
if (!validateCatalogCandidate(originalAudioMovie, { now, promote: true }).ok) {
  failures.push('verified original-audio movie should be promotion-ready');
}

const misorderedAnime = {
  title: {
    id: 'misordered-anime',
    title: 'Misordered Anime',
    kind: 'Anime',
    catalogOrigin: 'pending',
    poster: 'https://cdn.test/misordered-anime-poster.jpg',
    backdrop: 'https://cdn.test/misordered-anime-backdrop.jpg',
    anilistId: 202,
  },
  episodes: [{ seasonNumber: 1, episodeNumber: 1, title: 'Episode 1', playbackAvailable: false, verifiedAudio: ['sub', 'dub'] }],
};
if (validateCatalogCandidate(misorderedAnime, { now }).ok) failures.push('anime dub-first ordering should reject sub-before-dub metadata');

if (failures.length > 0) {
  console.error('Catalog admission policy contract failed:');
  failures.forEach(failure => console.error(`- ${failure}`));
  process.exitCode = 1;
} else {
  console.log('Catalog admission policy contract passed: pending candidates and promoted proof are separated, with dub-first anime ordering.');
}
