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

const repoRoot = path.resolve(import.meta.dirname, '..');
const packageVersion = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')).version;
const tauriVersion = JSON.parse(fs.readFileSync(path.join(repoRoot, 'src-tauri', 'tauri.conf.json'), 'utf8')).version;
const cargoVersion = fs.readFileSync(path.join(repoRoot, 'src-tauri', 'Cargo.toml'), 'utf8').match(/^version\s*=\s*"([^"]+)"/m)?.[1];
if (!/^\d+\.\d+\.\d+$/.test(version) || [packageVersion, tauriVersion, cargoVersion].some(value => value !== version)) {
  throw new Error('Release manifest version must match package.json, Tauri configuration and Cargo.toml.');
}

const installerName = `Viewmaxxing_${version}_x64-setup.exe`;
const installerPath = path.join(bundleDirectory, installerName);
const latestInstallerPath = path.join(bundleDirectory, 'Viewmaxxing_latest_x64-setup.exe');
const signaturePath = path.join(bundleDirectory, `${installerName}.sig`);
const signature = fs.readFileSync(signaturePath, 'utf8').trim();
if (!signature || !/^[A-Za-z0-9+/]+={0,2}$/.test(signature)) throw new Error(`Invalid updater signature: ${signaturePath}`);
if (!fs.statSync(installerPath).isFile() || fs.statSync(installerPath).size < 1024) {
  throw new Error(`Missing or incomplete installer: ${installerPath}`);
}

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
