import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

function argument(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const version = argument('--version');
const bundleDirectory = argument('--bundle-dir');
const outputPath = argument('--output');
const notes = argument('--notes', `Viewmaxxing Windows desktop beta ${version}.`);
const baseUrl = argument('--base-url', `https://github.com/dtman-gif/viewmaxxing/releases/download/v${version}`);

if (!version || !bundleDirectory || !outputPath) {
  throw new Error('Usage: node scripts/tauri_updater_manifest.mjs --version <version> --bundle-dir <dir> --output <file>');
}

const installerName = `Viewmaxxing_${version}_x64-setup.exe`;
const installerPath = path.join(bundleDirectory, installerName);
const latestInstallerPath = path.join(bundleDirectory, 'Viewmaxxing_latest_x64-setup.exe');
const signaturePath = path.join(bundleDirectory, `${installerName}.sig`);
const signature = fs.readFileSync(signaturePath, 'utf8').trim();
if (!signature) throw new Error(`Updater signature is empty: ${signaturePath}`);

const manifest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      signature,
      url: `${baseUrl}/${installerName}`,
    },
  },
};

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.copyFileSync(installerPath, latestInstallerPath);
fs.writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(`Wrote updater manifest: ${outputPath}`);
console.log(`Wrote stable Windows download: ${latestInstallerPath}`);
