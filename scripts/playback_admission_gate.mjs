import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

function parseArgs(argv) {
  const options = {
    origin: process.env.VIEWMAXXING_AUDIT_ORIGIN || '',
    mode: 'edges',
    filter: '',
    limit: 0,
    includeLive: false,
    delayMs: 350,
    out: '',
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === '--origin' && next) options.origin = next;
    else if (arg === '--mode' && next) options.mode = next;
    else if (arg === '--filter' && next) options.filter = next;
    else if (arg === '--limit' && next) options.limit = Math.max(0, Number(next) || 0);
    else if (arg === '--include-live') options.includeLive = true;
    else if (arg === '--delay-ms' && next) options.delayMs = Math.max(0, Math.min(5000, Number(next) || 0));
    else if (arg === '--out' && next) options.out = next;
  }
  if (!options.origin) {
    throw new Error('Admission gate requires --origin or VIEWMAXXING_AUDIT_ORIGIN; refusing to probe production implicitly.');
  }
  let parsedOrigin;
  try {
    parsedOrigin = new URL(options.origin);
  } catch {
    throw new Error(`Invalid admission-gate origin: ${options.origin}`);
  }
  if (!['http:', 'https:'].includes(parsedOrigin.protocol)) {
    throw new Error(`Admission-gate origin must use http or https: ${options.origin}`);
  }
  if (!['edges', 'full'].includes(options.mode)) throw new Error(`Unsupported admission-gate mode: ${options.mode}`);
  return options;
}

function run(command, args, shell = false) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', shell });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (signal) reject(new Error(`${command} terminated by ${signal}`));
      else if (code !== 0) reject(new Error(`${command} exited with status ${code}`));
      else resolve();
    });
  });
}

const options = parseArgs(process.argv.slice(2));
const windowsNpmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
const npmCommand = process.platform === 'win32' && existsSync(windowsNpmCli)
  ? { command: process.execPath, prefix: [windowsNpmCli], shell: false }
  : { command: process.platform === 'win32' ? 'npm.cmd' : 'npm', prefix: [], shell: process.platform === 'win32' };
console.log(`Playback admission gate: building and auditing ${options.origin} (${options.mode}).`);
await run(npmCommand.command, [...npmCommand.prefix, 'run', 'build'], npmCommand.shell);

const auditArgs = [
  'scripts/playback_audit.mjs',
  '--mode', options.mode,
  '--origin', options.origin,
  '--delay-ms', String(options.delayMs),
  '--strict',
  '--fail-on-year-drift',
  '--require-duration',
];
if (!options.includeLive) auditArgs.push('--no-live');
if (options.filter) auditArgs.push('--filter', options.filter);
if (options.limit > 0) auditArgs.push('--limit', String(options.limit));
if (options.out) auditArgs.push('--out', options.out);
await run(process.execPath, auditArgs);
console.log('Playback admission gate passed: catalog, relay, safeguard, strict identity/media/duration, and year-drift checks are green.');
