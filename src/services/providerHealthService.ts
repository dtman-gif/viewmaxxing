export type ProviderHealthIncidentScope = 'none' | 'provider-network' | 'canary';
export type ProviderHealthAlertLevel = 'none' | 'observe' | 'page';

export interface ProviderHealthSnapshot {
  status: 'healthy' | 'down';
  alertLevel: ProviderHealthAlertLevel;
  legacyStatus: 'healthy' | 'degraded' | 'down';
  approvedFallback: string | null;
  routeCoverage: {
    approved: number;
    total: number;
    providers: string[];
  };
  checkedAt: string;
  canary: {
    key: string;
    title: string;
    season: number;
    episode: number;
  };
  incident: {
    scope: ProviderHealthIncidentScope;
    reason: 'rate_limited' | 'provider-network' | 'user-failures' | 'runtime-policy' | 'no-approved-route' | null;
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

export const PROVIDER_HEALTH_STALE_AFTER_MS = 5 * 60 * 1000;

// A degraded canary may spend several seconds confirming slow legacy routes.
// Keep this longer than the probe window, but never make health a startup gate.
const HEALTH_REQUEST_TIMEOUT_MS = 9000;

function isHealthScope(value: unknown): value is ProviderHealthIncidentScope {
  return value === 'none' || value === 'provider-network' || value === 'canary';
}

function isAlertLevel(value: unknown): value is ProviderHealthAlertLevel {
  return value === 'none' || value === 'observe' || value === 'page';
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
    || incident?.reason === 'provider-network'
    || incident?.reason === 'user-failures'
    || incident?.reason === 'runtime-policy'
    || incident?.reason === 'no-approved-route'
    ? incident.reason
    : scope === 'provider-network'
      ? 'provider-network'
      : payload.status === 'down' ? 'no-approved-route' : null;
  const alertLevel = isAlertLevel(payload.alertLevel)
    ? payload.alertLevel
    : payload.status === 'healthy' ? 'none' : 'page';
  const routeCoverage = payload.routeCoverage && typeof payload.routeCoverage === 'object'
    ? payload.routeCoverage
    : {};
  const checkedAt = typeof payload.checkedAt === 'string' ? payload.checkedAt : '';
  if (!checkedAt || Number.isNaN(Date.parse(checkedAt))) return null;

  return {
    status: payload.status,
    alertLevel,
    legacyStatus: payload.legacyStatus === 'healthy' || payload.legacyStatus === 'degraded' || payload.legacyStatus === 'down'
      ? payload.legacyStatus
      : 'healthy',
    approvedFallback: typeof payload.approvedFallback === 'string' ? payload.approvedFallback : null,
    routeCoverage: {
      approved: Number.isFinite(routeCoverage.approved) ? Math.max(0, Number(routeCoverage.approved)) : 0,
      total: Number.isFinite(routeCoverage.total) ? Math.max(0, Number(routeCoverage.total)) : 0,
      providers: Array.isArray(routeCoverage.providers)
        ? routeCoverage.providers.filter((provider: unknown): provider is string => typeof provider === 'string').slice(0, 6)
        : [],
    },
    checkedAt,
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

export function getProviderHealthAgeMs(snapshot: ProviderHealthSnapshot, now = Date.now()): number | null {
  const checkedAt = Date.parse(snapshot.checkedAt);
  if (Number.isNaN(checkedAt)) return null;
  return Math.max(0, now - checkedAt);
}

export function isProviderHealthStale(snapshot: ProviderHealthSnapshot, now = Date.now()): boolean {
  const ageMs = getProviderHealthAgeMs(snapshot, now);
  return ageMs === null || ageMs > PROVIDER_HEALTH_STALE_AFTER_MS;
}

export async function fetchProviderHealth(options: { force?: boolean } = {}): Promise<ProviderHealthSnapshot | null> {
  const force = options.force === true;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), HEALTH_REQUEST_TIMEOUT_MS);

  try {
    const endpoint = force ? `/api/provider-health?refresh=${Date.now()}` : '/api/provider-health';
    const response = await fetch(endpoint, {
      // A manual refresh bypasses browser/CDN response caching. The endpoint
      // still uses its shared edge probe cache to keep one click from
      // amplifying upstream traffic.
      cache: force ? 'no-store' : 'default',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    // HTTP 503 is a valid health answer when the canary is down. Other
    // non-success responses are transport failures, not provider evidence.
    if (!response.ok && response.status !== 503) return null;
    const payload = await response.json().catch(() => null);
    return parseHealthSnapshot(payload);
  } catch {
    // The status channel must never block browsing or playback.
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}
