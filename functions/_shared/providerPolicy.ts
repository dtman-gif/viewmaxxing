import { readEdgeJson, writeEdgeJson } from './edgeCache';

export const APPROVED_PROVIDER_IDS = ['catflix', 'zeta', 'lamda', 'delta', 'filxer', 'prime', 'moviebox', 'videasy', 'hianime', 'flixhq'] as const;
export type ApprovedProviderId = typeof APPROVED_PROVIDER_IDS[number];

type KVNamespaceLike = {
  get: (key: string, type?: 'text' | 'json') => Promise<unknown | null>;
  put: (key: string, value: string, options?: { expirationTtl?: number }) => Promise<void>;
};

export type ProviderRuntimeEnv = {
  VIEWMAXXING_RUNTIME?: KVNamespaceLike;
};

export type ProviderPlaybackMode = 'normal' | 'browse-only';

export type ProviderPolicy = {
  version: number;
  disabledProviders: ApprovedProviderId[];
  playbackMode: ProviderPlaybackMode;
  reason: string | null;
  updatedAt: string | null;
  expiresAt: number | null;
};

const POLICY_KEY = 'provider-policy';
const POLICY_CACHE_TTL_MS = 15_000;
const DEFAULT_POLICY: ProviderPolicy = {
  version: 1,
  disabledProviders: [],
  playbackMode: 'normal',
  reason: null,
  updatedAt: null,
  expiresAt: null,
};

function isApprovedProvider(value: unknown): value is ApprovedProviderId {
  return typeof value === 'string' && (APPROVED_PROVIDER_IDS as readonly string[]).includes(value);
}

export function sanitizeProviderPolicy(value: unknown): ProviderPolicy {
  if (!value || typeof value !== 'object') return DEFAULT_POLICY;
  const record = value as Record<string, unknown>;
  const disabledProviders = Array.isArray(record.disabledProviders)
    ? [...new Set(record.disabledProviders.filter(isApprovedProvider))]
    : [];
  const version = Number.isInteger(record.version) && Number(record.version) > 0
    ? Number(record.version)
    : DEFAULT_POLICY.version;
  const expiresAt = Number.isFinite(record.expiresAt) && Number(record.expiresAt) > 0
    ? Number(record.expiresAt)
    : null;
  const playbackMode: ProviderPlaybackMode = record.playbackMode === 'browse-only'
    ? 'browse-only'
    : 'normal';

  // An expired remote policy must not keep a route disabled forever. The
  // default remains fail-open to the last-known-good application behavior.
  if (expiresAt !== null && expiresAt <= Date.now()) return DEFAULT_POLICY;

  return {
    version,
    disabledProviders,
    playbackMode,
    reason: typeof record.reason === 'string' ? record.reason.slice(0, 180) : null,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : null,
    expiresAt,
  };
}

export async function readProviderPolicy(env: ProviderRuntimeEnv): Promise<ProviderPolicy> {
  const cached = await readEdgeJson<ProviderPolicy>('provider-policy', POLICY_KEY);
  if (cached) return sanitizeProviderPolicy(cached);

  const store = env.VIEWMAXXING_RUNTIME;
  if (!store) return DEFAULT_POLICY;

  try {
    const remote = await store.get(POLICY_KEY, 'json');
    const policy = sanitizeProviderPolicy(remote);
    await writeEdgeJson('provider-policy', POLICY_KEY, policy, POLICY_CACHE_TTL_MS);
    return policy;
  } catch {
    // The control channel is an optimization and kill switch, never a startup
    // dependency. A KV outage leaves the normal approved routes in charge.
    return DEFAULT_POLICY;
  }
}

export function isProviderEnabled(policy: ProviderPolicy, provider: string): boolean {
  return isApprovedProvider(provider) && !policy.disabledProviders.includes(provider);
}
