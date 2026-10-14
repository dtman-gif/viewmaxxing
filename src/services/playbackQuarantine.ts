export interface PlaybackQuarantineIdentity {
  catalogId?: string;
  title: string;
  kind: 'movie' | 'tv' | 'anime';
  season?: number;
  episode?: number;
}

export interface PlaybackQuarantineEntry {
  key: string;
  createdAt: number;
  expiresAt: number;
  failureCount: number;
  reason: string;
}

const STORAGE_KEY = 'vm_playback_quarantine_v1';
const QUARANTINE_TTL_MS = 45 * 1000;
const MAX_ENTRIES = 80;
const memoryEntries = new Map<string, PlaybackQuarantineEntry>();

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function normalize(value: unknown): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

export function getPlaybackQuarantineKey(identity: PlaybackQuarantineIdentity): string {
  const titleKey = normalize(identity.catalogId || identity.title) || 'untitled';
  const episodeKey = identity.kind === 'movie'
    ? 'movie'
    : `s${identity.season || 0}e${identity.episode || 0}`;
  return `${titleKey}:${identity.kind}:${episodeKey}`;
}

function readEntries(): Map<string, PlaybackQuarantineEntry> {
  const entries = new Map(memoryEntries);
  const currentStorage = storage();
  if (!currentStorage) return entries;

  try {
    const parsed = JSON.parse(currentStorage.getItem(STORAGE_KEY) || '{}');
    if (!parsed || typeof parsed !== 'object') return entries;
    for (const [key, value] of Object.entries(parsed)) {
      if (!value || typeof value !== 'object') continue;
      const entry = value as Partial<PlaybackQuarantineEntry>;
      if (!Number.isFinite(entry.expiresAt) || Number(entry.expiresAt) <= Date.now()) continue;
      if (typeof entry.reason !== 'string') continue;
      entries.set(key, {
        key,
        createdAt: Number(entry.createdAt) || Date.now(),
        expiresAt: Number(entry.expiresAt),
        failureCount: Math.max(1, Number(entry.failureCount) || 1),
        reason: entry.reason.slice(0, 180),
      });
    }
  } catch {
    // A corrupt or unavailable browser store must never block playback.
  }
  return entries;
}

function writeEntries(entries: Map<string, PlaybackQuarantineEntry>): void {
  const now = Date.now();
  const active = [...entries.values()]
    .filter(entry => entry.expiresAt > now)
    .sort((left, right) => right.createdAt - left.createdAt)
    .slice(0, MAX_ENTRIES);

  memoryEntries.clear();
  active.forEach(entry => memoryEntries.set(entry.key, entry));

  const currentStorage = storage();
  if (!currentStorage) return;
  try {
    currentStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(Object.fromEntries(active.map(entry => [entry.key, entry]))),
    );
  } catch {
    // Quarantine is a safety enhancement; private mode/storage limits are
    // allowed to reduce it to the in-memory fallback.
  }
}

export function getPlaybackQuarantine(
  identity: PlaybackQuarantineIdentity,
): PlaybackQuarantineEntry | null {
  const entries = readEntries();
  const key = getPlaybackQuarantineKey(identity);
  const entry = entries.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    if (entry) {
      entries.delete(key);
      writeEntries(entries);
    }
    return null;
  }
  return entry;
}

export function rememberPlaybackQuarantine(
  identity: PlaybackQuarantineIdentity,
  reason: string,
): PlaybackQuarantineEntry {
  const entries = readEntries();
  const key = getPlaybackQuarantineKey(identity);
  const previous = entries.get(key);
  const entry: PlaybackQuarantineEntry = {
    key,
    createdAt: previous?.createdAt || Date.now(),
    expiresAt: Date.now() + QUARANTINE_TTL_MS,
    failureCount: (previous?.failureCount || 0) + 1,
    reason: String(reason || 'verified playback admission failed')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180),
  };
  entries.set(key, entry);
  writeEntries(entries);
  return entry;
}

export function clearPlaybackQuarantine(identity: PlaybackQuarantineIdentity): void {
  const entries = readEntries();
  entries.delete(getPlaybackQuarantineKey(identity));
  writeEntries(entries);
}
