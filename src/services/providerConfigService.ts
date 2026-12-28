export interface ProviderRuntimeConfig {
  id: string;
  enabled: boolean;
  priority?: number;
  label?: string;
  timeoutMs?: number;
}

const CONFIG_KEY = 'viewmaxxing.provider-config.v1';
const CONFIG_TTL_MS = 24 * 60 * 60 * 1000;
const REGISTERED_PROVIDER_IDS = new Set(['flixhq', 'lamda', 'catflix', 'filxer', 'delta', 'videasy', 'moviebox', 'prime', 'zeta', 'hianime', 'gogoanime', 'aniwave', 'megaplay', 'anitaku']);
let snapshot: ProviderRuntimeConfig[] | null = null;

function safeConfig(value: unknown): ProviderRuntimeConfig[] | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as { schemaVersion?: unknown; updatedAt?: unknown; providers?: unknown };
  if (input.schemaVersion !== 1 || typeof input.updatedAt !== 'string' || !Array.isArray(input.providers)) return null;
  const output: ProviderRuntimeConfig[] = [];
  const seen = new Set<string>();
  for (const candidate of input.providers) {
    if (!candidate || typeof candidate !== 'object') return null;
    const entry = candidate as Record<string, unknown>;
    if (typeof entry.id !== 'string' || !REGISTERED_PROVIDER_IDS.has(entry.id)) return null;
    if (seen.has(entry.id)) return null;
    seen.add(entry.id);
    if (typeof entry.enabled !== 'boolean') return null;
    if (entry.priority !== undefined && (!Number.isInteger(entry.priority) || (entry.priority as number) < 0 || (entry.priority as number) > 999)) return null;
    if (entry.timeoutMs !== undefined && (!Number.isInteger(entry.timeoutMs) || (entry.timeoutMs as number) < 1000 || (entry.timeoutMs as number) > 14000)) return null;
    if (entry.label !== undefined && (typeof entry.label !== 'string' || entry.label.length > 80)) return null;
    output.push({ id: entry.id, enabled: entry.enabled, ...(entry.priority !== undefined ? { priority: entry.priority as number } : {}), ...(entry.label !== undefined ? { label: entry.label as string } : {}), ...(entry.timeoutMs !== undefined ? { timeoutMs: entry.timeoutMs as number } : {}) });
  }
  return output;
}

function readCached(): ProviderRuntimeConfig[] | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null') as { expiresAt?: number; providers?: unknown } | null;
    return raw && typeof raw.expiresAt === 'number' && raw.expiresAt > Date.now() ? safeConfig({ schemaVersion: 1, updatedAt: new Date().toISOString(), providers: raw.providers }) : null;
  } catch { return null; }
}

export function getProviderRuntimeConfig(): ProviderRuntimeConfig[] | null { return snapshot; }

export function clearProviderRuntimeConfig(): void {
  snapshot = null;
  try { localStorage.removeItem(CONFIG_KEY); } catch { /* ignore */ }
}

export async function loadProviderRuntimeConfig(
  url = (import.meta.env as { VITE_PROVIDER_CONFIG_URL?: string }).VITE_PROVIDER_CONFIG_URL,
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderRuntimeConfig[] | null> {
  if (!url) return null;
  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== 'https:') return null;
  } catch { return null; }
  const cached = readCached();
  snapshot = cached;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetchImpl(url, { signal: controller.signal });
    if (!response.ok) return snapshot;
    const parsed = safeConfig(await response.json());
    if (!parsed) return snapshot;
    snapshot = parsed;
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify({ expiresAt: Date.now() + CONFIG_TTL_MS, providers: parsed })); } catch { /* ignore */ }
    return snapshot;
  } catch { return snapshot; } finally { window.clearTimeout(timer); }
}

export function applyProviderRuntimeOrder(providerIds: readonly string[]): string[] {
  const config = snapshot;
  if (!config) return [...providerIds];
  const byId = new Map(config.map(entry => [entry.id, entry]));
  return providerIds.filter(id => byId.get(id)?.enabled !== false).sort((a, b) => (byId.get(a)?.priority ?? 500) - (byId.get(b)?.priority ?? 500));
}

export function getProviderTimeoutMs(providerId: string, fallback: number): number {
  const configured = snapshot?.find(entry => entry.id === providerId)?.timeoutMs;
  return configured && configured >= 1000 && configured <= 14000 ? configured : fallback;
}
