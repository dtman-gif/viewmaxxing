export type ProviderHealthIncidentScope = 'none' | 'provider-network' | 'canary';

export interface ProviderHealthSnapshot {
  status: 'healthy' | 'down';
  legacyStatus: 'healthy' | 'degraded' | 'down';
  approvedFallback: string | null;
  checkedAt: string;
  canary: {
    key: string;
    title: string;
    season: number;
    episode: number;
  };
  incident: {
    scope: ProviderHealthIncidentScope;
    reason: 'rate_limited' | 'user-failures' | 'runtime-policy' | 'no-approved-route' | null;
    retryAfterSeconds: number | null;
  };
  policy: {
    version: number;
    disabledProviders: string[];
    updatedAt: string | null;
  };
  userTelemetry: {
    status: 'quiet' | 'elevated';
    observedAttempts: number;
    observedFailures: number;
    failureRate: number | null;
  };
}

// A degraded canary may spend several seconds confirming slow legacy routes.
// Keep this longer than the probe window, but never make health a startup gate.
const HEALTH_REQUEST_TIMEOUT_MS = 9000;

function isHealthScope(value: unknown): value is ProviderHealthIncidentScope {
  return value === 'none' || value === 'provider-network' || value === 'canary';
}

function parseHealthSnapshot(value: unknown): ProviderHealthSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const payload = value as Record<string, any>;
  const canary = payload.canary && typeof payload.canary === 'object' ? payload.canary : null;
  const incident = payload.incident && typeof payload.incident === 'object' ? payload.incident : null;
  if ((payload.status !== 'healthy' && payload.status !== 'down') || !canary || typeof canary.key !== 'string') {
    return null;
  }

  const scope = isHealthScope(incident?.scope)
    ? incident.scope
    : payload.status === 'down' ? 'canary' : 'none';
  const reason = incident?.reason === 'rate_limited'
    || incident?.reason === 'user-failures'
    || incident?.reason === 'runtime-policy'
    || incident?.reason === 'no-approved-route'
    ? incident.reason
    : scope === 'provider-network'
      ? 'rate_limited'
      : payload.status === 'down' ? 'no-approved-route' : null;

  return {
    status: payload.status,
    legacyStatus: payload.legacyStatus === 'healthy' || payload.legacyStatus === 'degraded' || payload.legacyStatus === 'down'
      ? payload.legacyStatus
      : 'healthy',
    approvedFallback: typeof payload.approvedFallback === 'string' ? payload.approvedFallback : null,
    checkedAt: typeof payload.checkedAt === 'string' ? payload.checkedAt : new Date().toISOString(),
    canary: {
      key: canary.key,
      title: typeof canary.title === 'string' ? canary.title : 'Current canary',
      season: Number.isFinite(canary.season) ? Number(canary.season) : 1,
      episode: Number.isFinite(canary.episode) ? Number(canary.episode) : 1,
    },
    incident: {
      scope,
      reason,
      retryAfterSeconds: Number.isFinite(incident?.retryAfterSeconds)
        ? Number(incident.retryAfterSeconds)
        : null,
    },
    policy: {
      version: Number.isInteger(payload.policy?.version) ? Number(payload.policy.version) : 1,
      disabledProviders: Array.isArray(payload.policy?.disabledProviders)
        ? payload.policy.disabledProviders.filter((provider: unknown): provider is string => typeof provider === 'string').slice(0, 6)
        : [],
      updatedAt: typeof payload.policy?.updatedAt === 'string' ? payload.policy.updatedAt : null,
    },
    userTelemetry: {
      status: payload.userTelemetry?.status === 'elevated' ? 'elevated' : 'quiet',
      observedAttempts: Number.isFinite(payload.userTelemetry?.observedAttempts) ? Number(payload.userTelemetry.observedAttempts) : 0,
      observedFailures: Number.isFinite(payload.userTelemetry?.observedFailures) ? Number(payload.userTelemetry.observedFailures) : 0,
      failureRate: Number.isFinite(payload.userTelemetry?.failureRate) ? Number(payload.userTelemetry.failureRate) : null,
    },
  };
}

export async function fetchProviderHealth(): Promise<ProviderHealthSnapshot | null> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), HEALTH_REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch('/api/provider-health', {
      cache: 'default',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => null);
    return parseHealthSnapshot(payload);
  } catch {
    // The status channel must never block browsing or playback.
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}
