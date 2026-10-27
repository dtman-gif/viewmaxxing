import { readFile } from 'node:fs/promises';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..');
const source = await readFile(path.join(repoRoot, 'functions/api/provider-health.ts'), 'utf8');
const routeSource = await readFile(path.join(repoRoot, 'functions/_shared/vidnestProviderRoutes.ts'), 'utf8');
const failures = [];

const required = [
  'const MIN_SHARED_RATE_LIMITS = 2;',
  "VIDNEST_PROVIDER_FAILURE_DOMAIN",
  'failureDomain: VIDNEST_PROVIDER_FAILURE_DOMAIN',
  'const HEALTH_PROBE_ORDER = [',
  'async function probeProviders(',
  'HEALTH_PROBE_ORDER.slice(0, MIN_SHARED_RATE_LIMITS)',
  'if (rateLimitedCount >= MIN_SHARED_RATE_LIMITS) break;',
  'probeSuppressed: true,',
  "strategy: 'shared-upstream-bounded',",
  'fingerprint: incidentFingerprint',
  'observedProviderCount: incidentProviders.length',
];

for (const marker of required) {
  if (!source.includes(marker)) failures.push(`missing ${marker}`);
}
if (!routeSource.includes("VIDNEST_PROVIDER_FAILURE_DOMAIN = 'vidnest-resolver-egress'")) {
  failures.push('missing shared VidNest failure-domain constant');
}

if (source.includes('Promise.all(PROVIDERS.map(provider => probe(')) {
  failures.push('health probes must not fan out across every provider in one Promise.all');
}

if (failures.length > 0) {
  console.error('Provider health contract failed:');
  failures.forEach(failure => console.error(`- ${failure}`));
  process.exitCode = 1;
} else {
  console.log('Provider health contract passed: shared-upstream probes are bounded and suppressed after confirmed rate limits.');
}
