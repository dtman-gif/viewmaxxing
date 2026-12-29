import { readFile } from 'node:fs/promises';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..');
const source = await readFile(path.join(repoRoot, 'src/components/VideoPlayerModal.tsx'), 'utf8');
const failures = [];

const required = [
  'video.defaultMuted = true;',
  'let autoplayInFlight = false;',
  'if (autoplayInFlight) return;',
  'if (performance.now() < autoplayDeadline && autoplayTimer === null)',
  'performance.now() >= autoplayDeadline && video.paused',
];

for (const marker of required) {
  if (!source.includes(marker)) failures.push(`missing ${marker}`);
}

const openingRetryBlock = /openingSeekTimer = window\.setTimeout\(\(\) => \{[\s\S]*?beginHealthCheck\(\);[\s\S]*?attemptAutoplay\(\);[\s\S]*?\}, 250\);/;
if (!openingRetryBlock.test(source)) failures.push('opening-floor retry must call autoplay after the seek settles');
if (!/if \(elapsed >= 4500 && video\.paused\) \{[\s\S]*?attemptAutoplay\(\);/.test(source)) {
  failures.push('startup health must retry autoplay before showing Start playback');
}

if (failures.length > 0) {
  console.error('Player autoplay contract failed:');
  failures.forEach(failure => console.error(`- ${failure}`));
  process.exitCode = 1;
} else {
  console.log('Player autoplay contract passed: muted startup retries through the opening-floor seek and only shows Start playback after the bounded deadline.');
}
