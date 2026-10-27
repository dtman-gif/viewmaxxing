import { readFile } from 'node:fs/promises';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..');
const source = await readFile(path.join(repoRoot, 'scripts', 'native_playback_canary.mjs'), 'utf8');
const failures = [];
const required = [
  "key: 'movie'",
  "key: 'tv'",
  "key: 'anime-sub'",
  "key: 'anime-dub'",
  'identity',
  'expectedAudio',
  'readyState',
  'duration',
  'currentTime',
  'playheadAdvanced',
  'break;',
  'Native playback canary failed at',
  'Evidence written to',
];

for (const marker of required) {
  if (!source.includes(marker)) failures.push(`missing ${marker}`);
}
if (!source.includes("document.querySelector('video:last-of-type')")) failures.push('canary must inspect a native video element');
if (!source.includes('element.currentSrc || element.src')) failures.push('canary must require a native media source');
if (!source.includes('await page.waitForTimeout(8000)')) failures.push('canary must observe an advancing playhead, not only readyState');

if (failures.length > 0) {
  console.error('Native playback canary contract failed:');
  failures.forEach(failure => console.error(`- ${failure}`));
  process.exitCode = 1;
} else {
  console.log('Native playback canary contract passed: four bounded UI cases require identity, audio, native media, duration, and playhead proof.');
}
