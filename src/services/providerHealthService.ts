import { PlaybackState } from './playbackStatusService';

export type ProviderHealthStatus = 'healthy' | 'down';
export type ProviderAlertLevel = 'none' | 'observe' | 'page';
export type ProviderIncidentScope = 'none' | 'provider-network' | 'canary';
export type ProviderCanaryKind = 'movie' | 'tv' | 'anime';
export type ProviderIncidentReason =
  | 'rate_limited'
  | 'provider-network'
  | 'no-approved-route'
  | 'user-failures'
  | 'runtime-policy'
  | null;
export type ProviderPlaybackGateMode = 'open' | 'limited' | 'browse-only';

export interface ProviderRouteResult {
  id: string;
  route?: string;
  failureDomain?: string;
  ok: boolean;
  status?: number;
  detail?: string;
  elapsedMs?: number;
  probeSuppressed?: boolean;
}

export interface ProviderHealthSnapshot {
  service: 'viewmaxxing';
  status: ProviderHealthStatus;
  alertLevel: ProviderAlertLevel;
  checkedAt: string | null;
  canary: {
    key: string;
    title: string;
    kind: ProviderCanaryKind;
    season?: number;
    episode?: number;
  };
  playbackProof: {
    status: 'unverified' | 'verified';
    scope: 'route-health' | 'native-canary';
  };
  legacyStatus: 'healthy' | 'degraded' | 'down';
  approvedFallback: string | null;
  routeCoverage: {
    approved: number;
    total: number;
    providers: string[];
    failureDomains: {
      approved: string[];
      total: string[];
    };
  };
  incident: {
    scope: ProviderIncidentScope;
    reason: ProviderIncidentReason;
    retryAfterSeconds: number | null;
    fingerprint: string | null;
    failureDomain: string | null;
    observedProviderCount: number;
  };
  policy: {
    version: number;
    disabledProviders: string[];
    playbackMode: 'normal' | 'browse-only';
    reason: string | null;
    updatedAt: string | null;
    expiresAt: number | null;
  };
  userTelemetry: {
    status: 'quiet' | 'elevated';
    observedAttempts: number;
    observedFailures: number;
    failureRate: number | null;
  };
  probe?: {
    strategy: string;
    attempted: number;
    suppressed: number;
    sharedRateLimitObserved: boolean;
  };
  providers: ProviderRouteResult[];
  nextRotationInMs?: number;
}

const PROVIDER_HEALTH_PATH = '/api/provider-health';
const PROVIDER_HEALTH_TIMEOUT_MS = 9000;
const PROVIDER_HEALTH_STALE_MS = 5 * 60 * 1000;

function asPositiveNumber(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function asTimestamp(value: unknown): string | null {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0))]
    : [];
}

function asRouteResult(value: unknown): ProviderRouteResult | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id) return null;
  return {
    id: record.id,
    ...(typeof record.route === 'string' ? { route: record.route } : {}),
    ...(typeof record.failureDomain === 'string' ? { failureDomain: record.failureDomain } : {}),
    ok: record.ok === true,
    ...(asPositiveNumber(record.status) !== undefined ? { status: Number(record.status) } : {}),
    ...(typeof record.detail === 'string' ? { detail: record.detail } : {}),
    ...(asPositiveNumber(record.elapsedMs) !== undefined ? { elapsedMs: Number(record.elapsedMs) } : {}),
    ...(record.probeSuppressed === true ? { probeSuppressed: true } : {}),
  };
}

function deriveLegacyStatus(providers: ProviderRouteResult[], value: unknown): ProviderHealthSnapshot['legacyStatus'] {
  if (value === 'healthy' || value === 'degraded' || value === 'down') return value;
  const legacy = providers.filter(provider => provider.id === 'lamda' || provider.id === 'prime');
  if (legacy.length === 0 || legacy.every(provider => provider.ok)) return 'healthy';
  return legacy.some(provider => provider.ok) ? 'degraded' : 'down';
}

function deriveIncident(
  body: Record<string, unknown>,
  providers: ProviderRouteResult[],
  status: ProviderHealthStatus,
): ProviderHealthSnapshot['incident'] {
  const raw = body.incident && typeof body.incident === 'object'
    ? body.incident as Record<string, unknown>
    : null;
  const rawScope = raw?.scope;
  const rawReason = raw?.reason;
  const hasRateLimit = providers.some(provider =>
    provider.status === 403 && /rate.?limit|ip blocked|excessive|too many/i.test(provider.detail || ''),
  );
  const scope: ProviderIncidentScope = rawScope === 'provider-network' || rawScope === 'canary' || rawScope === 'none'
    ? rawScope
    : status === 'down'
      ? hasRateLimit ? 'provider-network' : 'canary'
      : 'none';
  const reason: ProviderIncidentReason = rawReason === 'rate_limited'
    || rawReason === 'provider-network'
    || rawReason === 'no-approved-route'
    || rawReason === 'user-failures'
    || rawReason === 'runtime-policy'
    ? rawReason
    : status === 'down'
      ? hasRateLimit ? 'rate_limited' : 'no-approved-route'
      : null;
  const retryAfterSeconds = asPositiveNumber(raw?.retryAfterSeconds);
  return {
    scope,
    reason,
    retryAfterSeconds: retryAfterSeconds === undefined ? null : Math.round(retryAfterSeconds),
    fingerprint: typeof raw?.fingerprint === 'string' && raw.fingerprint ? raw.fingerprint : null,
    failureDomain: typeof raw?.failureDomain === 'string' && raw.failureDomain ? raw.failureDomain : null,
    observedProviderCount: asPositiveNumber(raw?.observedProviderCount) === undefined
      ? 0
      : Math.round(Number(raw?.observedProviderCount)),
  };
}

export function parseProviderHealth(payload: unknown): ProviderHealthSnapshot {
  if (!payload || typeof payload !== 'object') throw new Error('Provider health returned an invalid response.');
  const body = payload as Record<string, unknown>;
  const providers = Array.isArray(body.providers)
    ? body.providers.map(asRouteResult).filter((provider): provider is ProviderRouteResult => Boolean(provider))
    : [];
  const approvedProviders = providers.filter(provider => provider.ok);
  const status: ProviderHealthStatus = providers.length > 0
    ? approvedProviders.length > 0 ? 'healthy' : 'down'
    : body.status === 'healthy' ? 'healthy' : 'down';
  const legacyStatus = deriveLegacyStatus(providers, body.legacyStatus);
  const rawCoverage = body.routeCoverage && typeof body.routeCoverage === 'object'
    ? body.routeCoverage as Record<string, unknown>
    : null;
  const coverageApproved = asPositiveNumber(rawCoverage?.approved);
  const coverageTotal = asPositiveNumber(rawCoverage?.total);
  const rawFailureDomains = rawCoverage?.failureDomains && typeof rawCoverage.failureDomains === 'object'
    ? rawCoverage.failureDomains as Record<string, unknown>
    : null;
  const coverageFailureDomains = {
    approved: asStringArray(rawFailureDomains?.approved),
    total: asStringArray(rawFailureDomains?.total),
  };
  if (coverageFailureDomains.total.length === 0) {
    coverageFailureDomains.total = [...new Set(providers.map(provider => provider.failureDomain).filter((domain): domain is string => Boolean(domain)))];
  }
  if (coverageFailureDomains.approved.length === 0) {
    coverageFailureDomains.approved = [...new Set(approvedProviders.map(provider => provider.failureDomain).filter((domain): domain is string => Boolean(domain)))];
  }
  const incident = deriveIncident(body, providers, status);
  const rawPolicy = body.policy && typeof body.policy === 'object' ? body.policy as Record<string, unknown> : null;
  const rawTelemetry = body.userTelemetry && typeof body.userTelemetry === 'object'
    ? body.userTelemetry as Record<string, unknown>
    : null;
  const rawProbe = body.probe && typeof body.probe === 'object'
    ? body.probe as Record<string, unknown>
    : null;
  const observedAttempts = asPositiveNumber(rawTelemetry?.observedAttempts) || 0;
  const observedFailures = asPositiveNumber(rawTelemetry?.observedFailures) || 0;
  const rawFailureRate = rawTelemetry?.failureRate === null || rawTelemetry?.failureRate === undefined
    ? Number.NaN
    : Number(rawTelemetry.failureRate);

  const alertLevel: ProviderAlertLevel = body.alertLevel === 'page' || body.alertLevel === 'observe' || body.alertLevel === 'none'
    ? body.alertLevel
    : status === 'down'
      ? 'page'
      : legacyStatus === 'healthy' ? 'none' : 'observe';

  const canaryRecord = body.canary && typeof body.canary === 'object'
    ? body.canary as Record<string, unknown>
    : {};
  const canaryKind: ProviderCanaryKind = canaryRecord.kind === 'movie'
    || canaryRecord.kind === 'anime'
    ? canaryRecord.kind
    : 'tv';
  const rawPlaybackProof = body.playbackProof && typeof body.playbackProof === 'object'
    ? body.playbackProof as Record<string, unknown>
    : null;
  return {
    service: 'viewmaxxing',
    status,
    alertLevel,
    checkedAt: asTimestamp(body.checkedAt),
    canary: {
      key: typeof canaryRecord.key === 'string' ? canaryRecord.key : 'current-canary',
      title: typeof canaryRecord.title === 'string' ? canaryRecord.title : 'Current canary',
      kind: canaryKind,
      ...(asPositiveNumber(canaryRecord.season) !== undefined ? { season: Number(canaryRecord.season) } : {}),
      ...(asPositiveNumber(canaryRecord.episode) !== undefined ? { episode: Number(canaryRecord.episode) } : {}),
    },
    playbackProof: {
      status: rawPlaybackProof?.status === 'verified' ? 'verified' : 'unverified',
      scope: rawPlaybackProof?.scope === 'native-canary' ? 'native-canary' : 'route-health',
    },
    legacyStatus,
    approvedFallback: typeof body.approvedFallback === 'string' && body.approvedFallback
      ? body.approvedFallback
      : null,
    routeCoverage: {
      approved: coverageApproved === undefined ? approvedProviders.length : Math.round(coverageApproved),
      total: coverageTotal === undefined ? providers.length : Math.round(coverageTotal),
      providers: approvedProviders.map(provider => provider.id),
      failureDomains: coverageFailureDomains,
    },
    incident,
    policy: {
      version: asPositiveNumber(rawPolicy?.version) === undefined ? 1 : Math.round(Number(rawPolicy?.version)),
      disabledProviders: Array.isArray(rawPolicy?.disabledProviders)
        ? rawPolicy.disabledProviders.filter((provider): provider is string => typeof provider === 'string')
        : [],
      playbackMode: rawPolicy?.playbackMode === 'browse-only' ? 'browse-only' : 'normal',
      reason: typeof rawPolicy?.reason === 'string' ? rawPolicy.reason : null,
      updatedAt: asTimestamp(rawPolicy?.updatedAt),
      expiresAt: asPositiveNumber(rawPolicy?.expiresAt) === undefined
        ? null
        : Math.round(Number(rawPolicy?.expiresAt)),
    },
    userTelemetry: {
      status: rawTelemetry?.status === 'elevated' ? 'elevated' : 'quiet',
      observedAttempts,
      observedFailures,
      failureRate: Number.isFinite(rawFailureRate) ? rawFailureRate : null,
    },
    ...(rawProbe && typeof rawProbe.strategy === 'string'
      ? {
        probe: {
          strategy: rawProbe.strategy,
          attempted: asPositiveNumber(rawProbe.attempted) || 0,
          suppressed: asPositiveNumber(rawProbe.suppressed) || 0,
          sharedRateLimitObserved: rawProbe.sharedRateLimitObserved === true,
        },
      }
      : {}),
    providers,
    ...(asPositiveNumber(body.nextRotationInMs) !== undefined
      ? { nextRotationInMs: Number(body.nextRotationInMs) }
      : {}),
  };
}

export async function fetchProviderHealth(options: { force?: boolean } = {}): Promise<ProviderHealthSnapshot> {
  const url = new URL(PROVIDER_HEALTH_PATH, window.location.origin);
  if (options.force) url.searchParams.set('refresh', String(Date.now()));
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), PROVIDER_HEALTH_TIMEOUT_MS);
  try {
    const response = await fetch(url.toString(), { cache: 'no-store', signal: controller.signal });
    const body = await response.json().catch(() => null);
    if (!response.ok && response.status !== 503) {
      throw new Error(`Provider health returned HTTP ${response.status}.`);
    }
    return parseProviderHealth(body);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('The provider pulse timed out before it returned a result.');
    }
    throw error instanceof Error ? error : new Error('The provider pulse could not be read.');
  } finally {
    window.clearTimeout(timeout);
  }
}

export function getProviderHealthAgeMs(snapshot: ProviderHealthSnapshot | null, now = Date.now()): number | null {
  if (!snapshot?.checkedAt) return null;
  const age = now - Date.parse(snapshot.checkedAt);
  return Number.isFinite(age) ? Math.max(0, age) : null;
}

export function isProviderHealthStale(snapshot: ProviderHealthSnapshot | null, now = Date.now()): boolean {
  const age = getProviderHealthAgeMs(snapshot, now);
  return age === null || age > PROVIDER_HEALTH_STALE_MS;
}

export function formatProviderHealthAge(snapshot: ProviderHealthSnapshot | null, now = Date.now()): string {
  const age = getProviderHealthAgeMs(snapshot, now);
  if (age === null) return 'No recent pulse';
  if (age < 60 * 1000) return 'Updated just now';
  const minutes = Math.floor(age / (60 * 1000));
  if (minutes < 60) return `Updated ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return `Updated ${Math.floor(hours / 24)}d ago`;
  return `Updated ${hours}h ago`;
}

export function getProviderHealthState(snapshot: ProviderHealthSnapshot | null): PlaybackState {
  if (!snapshot) return 'limited';
  if (snapshot.status === 'down') return 'down';
  const partialRouteCoverage = snapshot.routeCoverage.total > 0
    && snapshot.routeCoverage.approved < snapshot.routeCoverage.total;
  if (snapshot.alertLevel === 'observe'
    || partialRouteCoverage
    || snapshot.legacyStatus !== 'healthy'
    || snapshot.userTelemetry.status === 'elevated') {
    return 'limited';
  }
  return 'clear';
}

export interface ProviderPlaybackGate {
  mode: ProviderPlaybackGateMode;
  message: string;
  retryAfterSeconds: number | null;
}

export function getProviderPlaybackGate(snapshot: ProviderHealthSnapshot | null): ProviderPlaybackGate {
  if (!snapshot) {
    // Health is advisory when unavailable. A failed pulse must not become a
    // permanent client-side denial; the native resolver remains fail-closed.
    return {
      mode: 'open',
      message: 'The provider pulse is unavailable; playback will verify the route when selected.',
      retryAfterSeconds: null,
    };
  }

  const retryAfterSeconds = snapshot.incident.retryAfterSeconds;
  if (snapshot.policy.playbackMode === 'browse-only') {
    return {
      mode: 'browse-only',
      message: snapshot.policy.reason
        || 'New playback is temporarily unavailable while approved provider routes recover. Existing playback is not intentionally interrupted; browsing and watchlist actions remain available.',
      retryAfterSeconds,
    };
  }

  if (snapshot.status === 'down'
    && (snapshot.incident.scope === 'provider-network' || snapshot.routeCoverage.approved === 0)) {
    return {
      mode: 'browse-only',
      message: 'New playback is temporarily unavailable while approved provider routes recover. Existing playback is not intentionally interrupted; browsing and watchlist actions remain available.',
      retryAfterSeconds,
    };
  }

  const partialRouteCoverage = snapshot.routeCoverage.total > 0
    && snapshot.routeCoverage.approved < snapshot.routeCoverage.total;
  if (snapshot.status === 'down'
    || snapshot.alertLevel === 'observe'
    || partialRouteCoverage
    || snapshot.userTelemetry.status === 'elevated') {
    return {
      mode: 'limited',
      message: getProviderHealthReason(snapshot),
      retryAfterSeconds,
    };
  }

  return {
    mode: 'open',
    message: 'An approved route answered the current canary; native playback will still verify title identity, duration, media, and forward progress.',
    retryAfterSeconds: null,
  };
}

export function getProviderHealthReason(snapshot: ProviderHealthSnapshot | null): string {
  if (!snapshot) return 'The provider pulse has not returned a recent check.';
  const failureDomainNote = snapshot.incident.failureDomain
    ? ` Shared failure domain: ${getProviderFailureDomainLabel(snapshot.incident.failureDomain)}.`
    : '';
  const nativeProofNote = snapshot.playbackProof.status === 'verified'
    ? ' Native playback proof is recorded for this canary.'
    : ` This is only a ${snapshot.canary.kind} route-health signal; native title identity, duration, rendered media, and advancing playhead still require a browser canary.`;
  if (snapshot.status === 'down') {
    if (snapshot.incident.reason === 'rate_limited') {
      const probeNote = snapshot.probe?.sharedRateLimitObserved
        ? ' The health check stopped after two confirmed shared-edge responses instead of fanning out to every route.'
        : '';
      return `The upstream provider is rate-limiting requests, and no approved route is available for this check.${failureDomainNote}${probeNote}`;
    }
    return `No approved route returned a usable stream for the current ${snapshot.canary.kind} check (${snapshot.canary.title}).`;
  }
  if (snapshot.approvedFallback && snapshot.legacyStatus !== 'healthy') {
    const fallbackLabel = getProviderDisplayName(snapshot.approvedFallback);
    if (snapshot.incident.reason === 'rate_limited') {
      return `Some upstream routes are rate-limiting requests, but the approved ${fallbackLabel} fallback answered the canary.${nativeProofNote}`;
    }
    return `Some upstream routes are degraded, but the approved ${fallbackLabel} fallback answered the canary.${nativeProofNote}`;
  }
  if (snapshot.userTelemetry.status === 'elevated') {
    return 'Recent browser reports show more playback failures than usual. The route is still responding, so this needs investigation rather than a site-wide outage label.';
  }
  if (snapshot.legacyStatus !== 'healthy') {
    return `The older provider route is degraded, but an approved route answered the canary.${nativeProofNote}`;
  }
  return `No provider-wide outage is confirmed by the latest approved-route pulse.${nativeProofNote}`;
}

export function getProviderCanaryLabel(snapshot: ProviderHealthSnapshot | null): string {
  if (!snapshot) return 'No canary returned';
  const episode = snapshot.canary.season !== undefined && snapshot.canary.episode !== undefined
    ? ` · S${snapshot.canary.season} E${snapshot.canary.episode}`
    : '';
  return `${snapshot.canary.kind === 'movie' ? 'Movie' : snapshot.canary.kind === 'anime' ? 'Anime' : 'TV'} · ${snapshot.canary.title}${episode}`;
}

export function getProviderCanaryScopeLabel(snapshot: ProviderHealthSnapshot | null): string {
  if (!snapshot) return 'No canary scope';
  return snapshot.canary.kind === 'movie' ? 'Movie' : snapshot.canary.kind === 'anime' ? 'Anime' : 'TV';
}

export function getProviderNativeProofLabel(snapshot: ProviderHealthSnapshot | null): string {
  return snapshot?.playbackProof.status === 'verified' ? 'Native pass recorded' : 'Route signal only';
}

export function getProviderFailureDomainLabel(domain: string | null | undefined): string {
  if (!domain) return 'Unknown failure domain';
  if (domain === 'vidnest-resolver-egress') return 'VidNest resolver / egress edge';
  return domain;
}

export function getProviderIncidentLabel(snapshot: ProviderHealthSnapshot | null): string {
  if (!snapshot || snapshot.incident.scope === 'none') return 'No active incident';
  const domain = getProviderFailureDomainLabel(snapshot.incident.failureDomain);
  const fingerprint = snapshot.incident.fingerprint ? ` · ${snapshot.incident.fingerprint}` : '';
  return `${snapshot.incident.scope === 'provider-network' ? 'Shared provider incident' : 'Canary-scoped issue'} · ${domain}${fingerprint}`;
}

export function getProviderRouteCoverageLabel(snapshot: ProviderHealthSnapshot | null): string {
  if (!snapshot) return 'No route result';
  return `${snapshot.routeCoverage.approved} of ${snapshot.routeCoverage.total} approved routes responded`;
}

export function getProviderDisplayName(id: string): string {
  const labels: Record<string, string> = {
    anitaku: 'AniTaku',
    aniwave: 'AniWave',
    catflix: 'Catflix',
    gogoanime: 'GoGoAnime',
    hianime: 'HiAnime',
    lamda: 'Lamda',
    megaplay: 'MegaPlay',
    moviebox: 'MovieBox',
    prime: 'Prime',
    videasy: 'Videasy',
    zeta: 'Zeta',
  };
  return labels[id.toLowerCase()] || id;
}

export function getProviderRouteDetail(provider: ProviderRouteResult): string {
  if (provider.ok) return provider.detail || 'Route responded';
  if (provider.probeSuppressed) return provider.detail || 'Probe suppressed after a shared upstream rate limit';
  if (provider.status === 403) return 'Provider refused the request';
  if (provider.status === 404) return 'Title or episode was not found at this route';
  if (provider.status && provider.status >= 500) return 'Provider returned a server error';
  return provider.detail || 'Route did not respond';
}
