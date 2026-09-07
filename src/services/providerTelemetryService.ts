export type BrowserTelemetryProvider = 'lamda' | 'prime' | 'moviebox' | 'videasy' | 'zeta' | 'catflix' | 'hianime' | 'gogoanime' | 'aniwave' | 'megaplay' | 'anitaku';
export type BrowserTelemetryPhase = 'resolve' | 'media' | 'playback';
export type BrowserTelemetryOutcome = 'success' | 'failure';
export type BrowserTelemetryReason = 'rate-limited' | 'upstream' | 'timeout' | 'media' | 'runtime-policy' | 'unknown';

const TELEMETRY_STORAGE_KEY = 'vm_provider_telemetry_v1';
const DAILY_EVENT_CAP = 20;

function reserveEvent(): boolean {
  if (typeof localStorage === 'undefined') return true;
  const day = new Date().toISOString().slice(0, 10);
  try {
    const current = JSON.parse(localStorage.getItem(TELEMETRY_STORAGE_KEY) || '{}') as { day?: string; count?: number };
    const count = current.day === day && Number.isFinite(current.count) ? Number(current.count) : 0;
    if (count >= DAILY_EVENT_CAP) return false;
    localStorage.setItem(TELEMETRY_STORAGE_KEY, JSON.stringify({ day, count: count + 1 }));
    return true;
  } catch {
    return true;
  }
}

export function reportProviderTelemetry(event: {
  provider: BrowserTelemetryProvider;
  phase: BrowserTelemetryPhase;
  outcome: BrowserTelemetryOutcome;
  reason?: BrowserTelemetryReason;
}): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  if (!reserveEvent()) return;

  // No title, episode, account, IP, or device identifier is sent. The
  // browser cap plus the edge rate limit bounds both privacy exposure and KV
  // write volume, while failures remain visible enough to catch a fleet-wide
  // provider break between scheduled canary sweeps.
  void fetch('/api/provider-telemetry', {
    method: 'POST',
    credentials: 'omit',
    keepalive: true,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(event),
  }).catch(() => {});
}
