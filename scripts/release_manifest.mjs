import { createHash } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const distDir = resolve(root, 'dist');
const indexPath = resolve(distDir, 'index.html');
const outputArg = process.argv.find(argument => argument.startsWith('--out='));
const outputPath = resolve(root, outputArg ? outputArg.slice('--out='.length) : '.audit-results/release-manifest.json');
const noWrite = process.argv.includes('--no-write');

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function git(args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  return result.status === 0 ? result.stdout.trim() : '';
}

const indexHtml = await readFile(indexPath, 'utf8');
const assetPaths = [...indexHtml.matchAll(/(?:src|href)="(?:\.\/)?(assets\/[^"?#]+)"/g)]
  .map(match => match[1])
  .filter((asset, index, assets) => assets.indexOf(asset) === index);
const assets = [];
let assetText = '';

for (const assetPath of assetPaths) {
  const absolutePath = resolve(distDir, assetPath);
  const content = await readFile(absolutePath);
  const fileInfo = await stat(absolutePath);
  assetText += `\n${content.toString('utf8')}`;
  assets.push({
    path: assetPath,
    file: basename(assetPath),
    bytes: fileInfo.size,
    sha256: sha256(content),
  });
}

const statusLines = git(['status', '--short']).split(/\r?\n/).filter(Boolean);
const manifest = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  app: 'viewmaxxing-web',
  source: {
    head: git(['rev-parse', '--short', 'HEAD']) || null,
    dirtyEntries: statusLines.length,
    dirtyWorktree: statusLines.length > 0,
  },
  dist: {
    indexBytes: Buffer.byteLength(indexHtml),
    indexSha256: sha256(indexHtml),
    assets,
    markers: {
      hasTemporaryUnavailableLabel: assetText.includes('TEMPORARILY NOT WORKING'),
      hasNativeProofCopy: assetText.includes('Native playback proof'),
      hasSearchUpdateCopy: assetText.includes('Updating'),
    },
  },
  releaseBoundary: {
    publishDirectory: 'dist',
    sourceChangesRequireReview: statusLines.length > 0,
    nativePlaybackStillRequiresLiveCanary: true,
  },
};

if (!noWrite) {
  await writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

console.log(JSON.stringify({
  ...manifest,
  output: noWrite ? null : outputPath,
}, null, 2));
