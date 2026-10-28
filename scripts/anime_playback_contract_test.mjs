import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const worker = await readFile(path.join(repoRoot, 'functions/api/vidnest/[[path]].ts'), 'utf8');
const audit = await readFile(path.join(repoRoot, 'scripts/playback_audit.mjs'), 'utf8');
const browser = await readFile(path.join(repoRoot, 'src/services/directPlaybackService.ts'), 'utf8');

const checks = [
  ['worker declares the anime source defaults', worker.includes('const ANIME_SOURCE_HEADERS = {')],
  ['worker normalizes decrypted anime payloads', worker.includes('normalizeAnimePayload(payload)')],
  ['worker preserves a provider-specific referer', worker.includes('Referer: source.referer')],
  ['audit declares the same anime source defaults', audit.includes('const ANIME_PROVIDER_HEADERS = {')],
  ['audit probes anime sources with normalized headers', audit.includes('headers: animeSourceHeaders(source)')],
  ['browser resolver keeps its native anime header defaults', browser.includes('const ANIME_PROVIDER_HEADERS: Record<string, string> = {')],
];

const failed = checks.filter(([, passed]) => !passed).map(([label]) => label);
if (failed.length) {
  throw new Error(`Anime playback contract failed: ${failed.join('; ')}`);
}

console.log(`Anime playback contract passed (${checks.length} checks).`);
