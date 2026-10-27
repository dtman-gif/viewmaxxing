import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '..');
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'viewmaxxing-api-boundary-'));
const catalogBundlePath = path.join(tempRoot, 'liveCatalogService.mjs');
const healthBundlePath = path.join(tempRoot, 'providerHealthService.mjs');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      if (body instanceof Error) throw body;
      return body;
    },
  };
}

const storage = new Map();
globalThis.localStorage = {
  getItem(key) {
    return storage.has(key) ? storage.get(key) : null;
  },
  setItem(key, value) {
    storage.set(key, String(value));
  },
  removeItem(key) {
    storage.delete(key);
  },
  clear() {
    storage.clear();
  },
};

let fetchCalls = 0;
let fetchImpl = async () => jsonResponse(503, { error: 'contract outage' });
globalThis.fetch = async (...args) => {
  fetchCalls += 1;
  return fetchImpl(...args);
};

globalThis.window = {
  location: { origin: 'https://contract.test' },
  setTimeout,
  clearTimeout,
};

const incidentPayload = {
  service: 'viewmaxxing',
  status: 'down',
  alertLevel: 'page',
  checkedAt: new Date().toISOString(),
  canary: { key: 'contract', title: 'Contract canary', season: 1, episode: 1 },
  legacyStatus: 'down',
  approvedFallback: null,
  routeCoverage: { approved: 0, total: 6, providers: [] },
  incident: { scope: 'provider-network', reason: 'rate_limited', retryAfterSeconds: 20 },
  policy: {
    version: 1,
    disabledProviders: [],
    playbackMode: 'normal',
    reason: null,
    updatedAt: null,
    expiresAt: null,
  },
  userTelemetry: { status: 'quiet', observedAttempts: 0, observedFailures: 0, failureRate: null },
  providers: ['lamda', 'prime', 'moviebox', 'videasy', 'zeta', 'catflix']
    .map(id => ({ id, ok: false, status: 403, detail: 'rate limited' })),
};

try {
  await build({
    absWorkingDir: repoRoot,
    entryPoints: ['src/services/liveCatalogService.ts'],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: catalogBundlePath,
    logLevel: 'silent',
  });
  await build({
    absWorkingDir: repoRoot,
    entryPoints: ['src/services/providerHealthService.ts'],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: healthBundlePath,
    logLevel: 'silent',
  });

  const catalogModule = await import(pathToFileURL(catalogBundlePath).href);
  const healthModule = await import(pathToFileURL(healthBundlePath).href);

  storage.clear();
  fetchCalls = 0;
  fetchImpl = async () => jsonResponse(503, { error: 'local API unavailable' });
  const noCacheItems = await catalogModule.fetchLiveCatalogPulse('trending');
  assert(noCacheItems.length === 0, 'API outage with no cache must not create catalog items');
  assert(fetchCalls === 1, 'catalog outage should use one bounded request');

  storage.set('vm_live_catalog_v3:trending', JSON.stringify({
    fetchedAt: Date.now() - (16 * 60 * 1000),
    items: [
      { tmdbId: '604' },
      { tmdbId: '999999999' },
    ],
  }));
  const staleItems = await catalogModule.fetchLiveCatalogPulse('trending');
  assert(staleItems.some(item => item.tmdbId === '604'), 'stale cache must preserve a known curated identity');
  assert(!staleItems.some(item => item.tmdbId === '999999999'), 'stale cache must not admit an unknown identity');

  storage.clear();
  fetchImpl = async () => jsonResponse(200, {
    items: [
      { tmdbId: '604' },
      { tmdbId: '604' },
      { tmdbId: '999999999' },
    ],
  });
  const mappedItems = await catalogModule.fetchLiveCatalogPulse('tv');
  assert(mappedItems.length === 1 && mappedItems[0].tmdbId === '604', 'successful browse pulse must deduplicate and withhold unknown identities');

  fetchImpl = async () => jsonResponse(200, new Error('invalid JSON'));
  const malformedItems = await catalogModule.fetchLiveCatalogPulse('movies');
  assert(malformedItems.length === 0, 'malformed browse response must degrade to an empty safe result');

  fetchImpl = async () => jsonResponse(503, incidentPayload);
  const healthSnapshot = await healthModule.fetchProviderHealth();
  assert(healthSnapshot.status === 'down', 'provider-health HTTP 503 body must remain down');
  assert(healthSnapshot.incident.scope === 'provider-network', 'provider incident scope must survive the API boundary');
  assert(healthModule.getProviderPlaybackGate(healthSnapshot).mode === 'browse-only', 'provider-network 503 must close new playback');

  fetchImpl = async () => jsonResponse(500, { error: 'unexpected server error' });
  let threw = false;
  try {
    await healthModule.fetchProviderHealth();
  } catch {
    threw = true;
  }
  assert(threw, 'unexpected provider-health HTTP 500 must remain visible to the UI');
  assert(healthModule.getProviderPlaybackGate(null).mode === 'open', 'missing health must remain advisory and not block browsing');

  console.log('API boundary contract passed: catalog outage fallback, unknown-title quarantine, malformed responses, provider 503 gating, and unexpected health errors remain fail-safe.');
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
