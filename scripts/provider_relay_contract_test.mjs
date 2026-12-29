import { readFile } from 'node:fs/promises';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..');
const contracts = [
  {
    label: 'Pages relay',
    file: path.join(repoRoot, 'functions/api/vidnest/[[path]].ts'),
    required: [
      'isFlixHqWorkerMediaHost',
      'isFlixHqSegmentWorkerTarget',
      'decodeFlixHqWorkerSource',
      'filterSafeProviderHeaders',
      'const forwardProviderHeaders = !isProviderProxy || !!decodedFlixSource || isFlixHqSegmentWorker;',
      'if (forwardProviderHeaders)',
      "cache: 'no-store'",
      'headers: JSON.stringify(providerHeaders)',
      "readEdgeJson<Record<string, any>>('provider-health-gate', 'provider-network')",
      "const incidentGateActive = incidentGate?.status === 'down'",
      "code: 'provider_playback_paused'",
    ],
  },
  {
    label: 'Vite relay',
    file: path.join(repoRoot, 'vite.config.ts'),
    required: [
      "https://promox.vidnest.fun/${upstreamPath}",
      'isFlixHqWorkerMediaHost',
      'isFlixHqSegmentWorkerTarget',
      'decodeFlixHqWorkerSource',
      'filterSafeProviderHeaders',
      'const forwardProviderHeaders = !isProviderProxy || !!decodedFlixSource || isFlixHqSegmentWorker;',
      'if (forwardProviderHeaders)',
      "cache: 'no-store'",
      'headers: JSON.stringify(providerHeaders)',
    ],
  },
  {
    label: 'Shared FlixHQ relay policy',
    file: path.join(repoRoot, 'functions/_shared/mediaRelayPolicy.mjs'),
    required: [
      'isFlixHqCdnMediaSource',
      'isFlixHqSegmentWorkerTarget(nestedTarget) && !isFlixHqCdnMediaSource(nestedTarget)',
      '&& !isFlixHqCdnMediaSource(target)',
      'source.username || source.password || source.port',
      'if (!isFlixHqCdnMediaSource(nestedTarget)) target = nestedTarget;',
    ],
  },
  {
    label: 'Desktop direct resolver',
    file: path.join(repoRoot, 'src/services/directPlaybackService.ts'),
    required: [
      'const HEALTHY_DIRECT_REQUEST_TIMEOUT_MS = 13_500;',
      'const PROVIDER_MAX_ATTEMPTS = 2;',
      'const DIRECT_PROVIDER_MAX_ATTEMPTS = 2;',
      'const DIRECT_PROVIDER_RETRY_DELAY_MS = 180;',
      'const RECOVERY_PROBE_PROVIDER_COUNT = 3;',
      'TRANSIENT_PROVIDER_STATUSES.has(response.status)',
      'NON_RETRYABLE_PROVIDER_CODES.has(code)',
      'const maxAttempts = hasExplicitProviderRoute ? 1 : RESOLUTION_MAX_ATTEMPTS;',
      'if (directPath && !getDesktopResolverBaseUrl() && isResolverEgressBlocked())',
      'const recoveryProviders = healthyProviders.length > 0',
      'A shared health pause is advisory.',
      'getDesktopResolverBaseUrl() || DIRECT_PROVIDER_BASE',
      "...(!isTauriRuntime() && resolverEndpoint",
    ],
  },
];

const failures = [];
for (const contract of contracts) {
  const source = await readFile(contract.file, 'utf8');
  for (const required of contract.required) {
    if (!source.includes(required)) failures.push(`${contract.label}: missing ${required}`);
  }
}

for (const contract of contracts) {
  const source = await readFile(contract.file, 'utf8');
  if (source.includes("sourceUrl.hostname.endsWith('.workers.dev')")) {
    failures.push(`${contract.label}: broad .workers.dev admission must not return`);
  }
  if (contract.label === 'Pages relay' && !source.includes('allowDirectFallbackProbe')) {
    failures.push('Pages relay: direct fallback must remain a bounded circuit probe');
  }
  if (contract.label === 'Vite relay' && source.includes('https://new.vidnest.fun/')) {
    failures.push('Vite relay: stale new.vidnest.fun upstream must not return');
  }
}

if (failures.length > 0) {
  console.error('Provider relay contract failed:');
  failures.forEach(failure => console.error(`- ${failure}`));
  process.exitCode = 1;
} else {
  console.log('Provider relay contract passed: Pages and Vite relays keep proxy-header and no-store behavior aligned.');
}
