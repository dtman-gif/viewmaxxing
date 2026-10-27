import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  inspectAiringCatalog,
  loadCatalog,
} from './airing_catalog_admission.mjs';

const repoRoot = path.resolve(import.meta.dirname, '..');
const defaultConfigPath = path.join(repoRoot, 'scripts', 'airing_catalog_watch.json');
const defaultOutputPath = path.join(repoRoot, '.audit-results', 'airing-catalog-watch.json');

function parseArgs(argv) {
  const options = {
    configPath: defaultConfigPath,
    outputPath: defaultOutputPath,
    timeoutMs: 15000,
    failOnActionable: false,
    noWrite: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === '--config' && next) options.configPath = path.resolve(repoRoot, next);
    else if (arg === '--out' && next) options.outputPath = path.resolve(repoRoot, next);
    else if (arg === '--timeout-ms' && next) options.timeoutMs = Math.max(1000, Math.min(60000, Number(next) || 15000));
    else if (arg === '--fail-on-actionable') options.failOnActionable = true;
    else if (arg === '--no-write') options.noWrite = true;
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/airing_catalog_watch.mjs [--config <path>] [--out <path>] [--fail-on-actionable] [--no-write]');
      console.log('Read-only AniList watch. It reports catalog changes and playback gates; it never edits source or deploys.');
      process.exit(0);
    }
  }
  return options;
}

async function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

function normalizeChecks(config) {
  const entries = Array.isArray(config) ? config : config?.checks;
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('Airing watch config must contain a non-empty checks array.');
  }
  return entries.map((entry, index) => {
    const itemId = typeof entry?.itemId === 'string' ? entry.itemId.trim() : '';
    const season = Number(entry?.season);
    const anilistId = typeof entry?.anilistId === 'string' ? entry.anilistId.trim() : '';
    if (!itemId || !Number.isInteger(season) || season < 1) {
      throw new Error(`Airing watch config entry ${index + 1} needs itemId and a positive integer season.`);
    }
    return { itemId, season, anilistId };
  });
}

function previousFor(previousReport, check) {
  return previousReport?.checks?.find(previous => previous.itemId === check.itemId && previous.season === check.season) || null;
}

function buildWatchResult(result, previous) {
  const previousReleased = Array.isArray(previous?.releasedEpisodes) ? previous.releasedEpisodes : null;
  const newReleasedEpisodes = previousReleased
    ? result.releasedEpisodes.filter(episode => !previousReleased.includes(episode))
    : [];
  const playbackGateEpisodes = result.quarantinedEpisodes.filter(episode => result.releasedEpisodes.includes(episode));
  const catalogUpdateNeeded = result.missingFromCatalog;
  const invalidCatalogState = result.unreleasedInCatalog.length > 0 || result.duplicateCatalogNumbers.length > 0;
  const needsReview = !result.passed || playbackGateEpisodes.length > 0 || newReleasedEpisodes.length > 0;
  return {
    ...result,
    status: result.passed ? 'ok' : 'needs-review',
    newReleasedEpisodes,
    catalogUpdateNeeded,
    playbackGateEpisodes,
    invalidCatalogState,
    needsReview,
    sourceIdentityOnly: true,
    autoDeploy: false,
  };
}

async function run(options) {
  const config = await readJson(options.configPath);
  const checks = normalizeChecks(config);
  const previousReport = await readJson(options.outputPath);
  const catalog = await loadCatalog();
  const results = [];
  let hasErrors = false;

  for (const check of checks) {
    try {
      const admission = await inspectAiringCatalog({
        catalog,
        itemId: check.itemId,
        season: check.season,
        anilistId: check.anilistId,
        timeoutMs: options.timeoutMs,
      });
      results.push(buildWatchResult(admission, previousFor(previousReport, check)));
    } catch (error) {
      hasErrors = true;
      results.push({
        ...check,
        status: 'error',
        needsReview: true,
        sourceIdentityOnly: true,
        autoDeploy: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    source: 'AniList',
    readOnly: true,
    autoDeploy: false,
    checks: results,
    summary: {
      total: results.length,
      passed: results.filter(result => result.status === 'ok').length,
      needsReview: results.filter(result => result.needsReview).length,
      errors: results.filter(result => result.status === 'error').length,
    },
  };

  if (!options.noWrite) {
    await mkdir(path.dirname(options.outputPath), { recursive: true });
    await writeFile(options.outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }

  const actionable = results.filter(result => result.needsReview);
  console.log(`Airing catalog watch checked ${results.length} configured season(s): ${report.summary.passed} structurally current, ${actionable.length} needing review.`);
  for (const result of actionable) {
    const label = `${result.title || result.itemId} S${result.season}`;
    if (result.status === 'error') {
      console.log(`${label}: check error - ${result.error}`);
      continue;
    }
    if (result.catalogUpdateNeeded?.length > 0) {
      console.log(`${label}: add released episode(s) ${result.catalogUpdateNeeded.join(', ')} after catalog and playback admission.`);
    }
    if (result.newReleasedEpisodes?.length > 0) {
      console.log(`${label}: newly released episode(s) ${result.newReleasedEpisodes.join(', ')} detected.`);
    }
    if (result.playbackGateEpisodes?.length > 0) {
      console.log(`${label}: episode(s) ${result.playbackGateEpisodes.join(', ')} remain behind the native playback gate.`);
    }
    if (result.invalidCatalogState) {
      console.log(`${label}: catalog episode numbering needs correction before release.`);
    }
    for (const violation of result.violations || []) console.log(`${label}: ${violation}`);
  }
  if (!options.noWrite) console.log(`Report written to ${path.relative(repoRoot, options.outputPath)}.`);
  console.log('No source files were edited, no provider routes were probed, and no deployment was attempted.');

  if (hasErrors) process.exitCode = 1;
  if (options.failOnActionable && actionable.length > 0) process.exitCode = 2;
}

const invokedDirectly = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  try {
    await run(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(`Airing catalog watch failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
