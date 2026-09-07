import { readEdgeJson, writeEdgeJson } from './edgeCache';

export const TELEMETRY_PROVIDER_IDS = ['lamda', 'prime', 'moviebox', 'videasy', 'zeta', 'catflix', 'hianime', 'gogoanime', 'aniwave', 'megaplay', 'anitaku'] as const;
export type TelemetryProviderId = typeof TELEMETRY_PROVIDER_IDS[number];
export type TelemetryPhase = 'resolve' | 'media' | 'playback';
export type TelemetryOutcome = 'success' | 'failure';
export type TelemetryReason = 'rate-limited' | 'upstream' | 'timeout' | 'media' | 'runtime-policy' | 'unknown';

type KVNamespaceLike = {
  get: (key: string, type?: 'text' | 'json') => Promise<unknown | null>;
  put: (key: string, value: string, options?: { expirationTtl?: number }) => Promise<void>;
};

export type ProviderTelemetryEnv = {
  VIEWMAXXING_RUNTIME?: KVNamespaceLike;
};

export type ProviderTelemetryEvent = {
  provider: TelemetryProviderId;
  phase: TelemetryPhase;
  outcome: TelemetryOutcome;
  reason?: TelemetryReason;
};

type BucketCounts = {
  attempts: number;
  failures: number;
  rateLimited: number;
  byProvider: Record<string, { attempts: number; failures: number }>;
  byPhase: Record<string, { attempts: number; failures: number }>;
};

export type ProviderTelemetrySummary = {
  status: 'quiet' | 'elevated';
  windowSeconds: number;
  observedAttempts: number;
  observedFailures: number;
  failureRate: number | null;
  rateLimitedFailures: number;
  byProvider: Record<string, { attempts: number; failures: number }>;
  checkedAt: string;
};

const BUCKET_MS = 60_000;
const WINDOW_BUCKETS = 10;
const BUCKET_TTL_SECONDS = 20 * 60;
const MAX_BUCKET_EVENTS = 1_000;
const SUMMARY_CACHE_TTL_MS = 10_000;
const MIN_ELEVATED_ATTEMPTS = 8;
const MIN_ELEVATED_FAILURES = 5;
const ELEVATED_FAILURE_RATE = 0.55;

function bucketKey(timestamp: number): string {
  return `telemetry:bucket:${Math.floor(timestamp / BUCKET_MS)}`;
}

function emptyBucket(): BucketCounts {
  return { attempts: 0, failures: 0, rateLimited: 0, byProvider: {}, byPhase: {} };
}

function safeCount(value: unknown): number {
  return Number.isFinite(value) && Number(value) >= 0 ? Math.min(MAX_BUCKET_EVENTS, Math.floor(Number(value))) : 0;
}

function readBucket(value: unknown): BucketCounts {
  if (!value || typeof value !== 'object') return emptyBucket();
  const record = value as Record<string, any>;
  const output = emptyBucket();
  output.attempts = safeCount(record.attempts);
  output.failures = Math.min(output.attempts, safeCount(record.failures));
  output.rateLimited = Math.min(output.failures, safeCount(record.rateLimited));

  for (const [provider, counts] of Object.entries(record.byProvider || {})) {
    if (!TELEMETRY_PROVIDER_IDS.includes(provider as TelemetryProviderId) || !counts || typeof counts !== 'object') continue;
    const attempts = safeCount((counts as any).attempts);
    output.byProvider[provider] = {
      attempts,
      failures: Math.min(attempts, safeCount((counts as any).failures)),
    };
  }
  for (const [phase, counts] of Object.entries(record.byPhase || {})) {
    if (!['resolve', 'media', 'playback'].includes(phase) || !counts || typeof counts !== 'object') continue;
    const attempts = safeCount((counts as any).attempts);
    output.byPhase[phase] = {
      attempts,
      failures: Math.min(attempts, safeCount((counts as any).failures)),
    };
  }
  return output;
}

export async function recordProviderTelemetry(
  env: ProviderTelemetryEnv,
  event: ProviderTelemetryEvent,
  timestamp = Date.now(),
): Promise<boolean> {
  const store = env.VIEWMAXXING_RUNTIME;
  if (!store) return false;

  const key = bucketKey(timestamp);
  try {
    const bucket = readBucket(await store.get(key, 'json'));
    if (bucket.attempts >= MAX_BUCKET_EVENTS) return false;

    bucket.attempts += 1;
    if (event.outcome === 'failure') {
      bucket.failures += 1;
      if (event.reason === 'rate-limited') bucket.rateLimited += 1;
    }

    const provider = bucket.byProvider[event.provider] || { attempts: 0, failures: 0 };
    provider.attempts = Math.min(MAX_BUCKET_EVENTS, provider.attempts + 1);
    if (event.outcome === 'failure') provider.failures = Math.min(provider.attempts, provider.failures + 1);
    bucket.byProvider[event.provider] = provider;

    const phase = bucket.byPhase[event.phase] || { attempts: 0, failures: 0 };
    phase.attempts = Math.min(MAX_BUCKET_EVENTS, phase.attempts + 1);
    if (event.outcome === 'failure') phase.failures = Math.min(phase.attempts, phase.failures + 1);
    bucket.byPhase[event.phase] = phase;

    await store.put(key, JSON.stringify(bucket), { expirationTtl: BUCKET_TTL_SECONDS });
    return true;
  } catch {
    // Telemetry must never delay or break playback.
    return false;
  }
}

export async function readProviderTelemetry(env: ProviderTelemetryEnv, timestamp = Date.now()): Promise<ProviderTelemetrySummary> {
  const store = env.VIEWMAXXING_RUNTIME;
  if (!store) return quietSummary(timestamp);

  const cached = await readEdgeJson<ProviderTelemetrySummary>('provider-telemetry-summary', 'window');
  if (cached) return cached;

  const currentBucket = Math.floor(timestamp / BUCKET_MS);
  let observedAttempts = 0;
  let observedFailures = 0;
  let rateLimitedFailures = 0;
  const byProvider: Record<string, { attempts: number; failures: number }> = {};

  try {
    const buckets = await Promise.all(Array.from({ length: WINDOW_BUCKETS }, (_, index) =>
      store.get(`telemetry:bucket:${currentBucket - index}`, 'json'),
    ));
    for (const raw of buckets) {
      const bucket = readBucket(raw);
      observedAttempts += bucket.attempts;
      observedFailures += bucket.failures;
      rateLimitedFailures += bucket.rateLimited;
      for (const [provider, counts] of Object.entries(bucket.byProvider)) {
        const total = byProvider[provider] || { attempts: 0, failures: 0 };
        total.attempts += counts.attempts;
        total.failures += counts.failures;
        byProvider[provider] = total;
      }
    }
  } catch {
    return quietSummary(timestamp);
  }

  const failureRate = observedAttempts > 0 ? observedFailures / observedAttempts : null;
  const elevated = observedAttempts >= MIN_ELEVATED_ATTEMPTS
    && observedFailures >= MIN_ELEVATED_FAILURES
    && (failureRate || 0) >= ELEVATED_FAILURE_RATE;
  const summary: ProviderTelemetrySummary = {
    status: elevated ? 'elevated' : 'quiet',
    windowSeconds: WINDOW_BUCKETS * (BUCKET_MS / 1000),
    observedAttempts,
    observedFailures,
    failureRate,
    rateLimitedFailures,
    byProvider,
    checkedAt: new Date(timestamp).toISOString(),
  };
  await writeEdgeJson('provider-telemetry-summary', 'window', summary, SUMMARY_CACHE_TTL_MS);
  return summary;
}

function quietSummary(timestamp: number): ProviderTelemetrySummary {
  return {
    status: 'quiet',
    windowSeconds: WINDOW_BUCKETS * (BUCKET_MS / 1000),
    observedAttempts: 0,
    observedFailures: 0,
    failureRate: null,
    rateLimitedFailures: 0,
    byProvider: {},
    checkedAt: new Date(timestamp).toISOString(),
  };
}

export async function allowTelemetryRequest(request: Request): Promise<boolean> {
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip) return true;

  // Keep only a short-lived, truncated digest in the edge cache. The raw IP
  // never enters telemetry KV and the key expires after one request window.
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip));
    const suffix = [...new Uint8Array(digest)].slice(0, 8).map(byte => byte.toString(16).padStart(2, '0')).join('');
    const key = `client:${suffix}`;
    if (await readEdgeJson<boolean>('provider-telemetry-rate', key)) return false;
    await writeEdgeJson('provider-telemetry-rate', key, true, 5_000);
    return true;
  } catch {
    return true;
  }
}
