import { Episode, MediaItem, MediaKind } from '../types/media';

export type PlaybackState = 'clear' | 'limited' | 'down';
export type PlaybackEvidenceStatus = 'working' | 'failed';
export type PlaybackProofState = 'verified' | 'not-recently-tested' | 'quarantined';

export interface PlaybackEvidence {
  key: string;
  mediaId: string;
  title: string;
  kind: MediaKind;
  seasonNumber?: number;
  episodeNumber?: number;
  status: PlaybackEvidenceStatus;
  checkedAt: string;
  expiresAt: string;
  message: string;
  provider?: string;
  durationSeconds?: number;
  expectedDurationSeconds?: number;
}

export interface PlaybackEvidenceInput {
  mediaId: string;
  title: string;
  kind: MediaKind;
  seasonNumber?: number;
  episodeNumber?: number;
  expectedDurationSeconds?: number;
  actualDurationSeconds?: number;
  provider?: string;
  // The current player historically reports a successful check as `ready`.
  // Normalize that legacy name here so the redesigned status model stays
  // compatible with already-shipped playback instrumentation.
  outcome: PlaybackEvidenceStatus | 'ready';
  error?: string;
}

export interface PlaybackEpisodeReport {
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  state: PlaybackState;
  proofState: PlaybackProofState;
  reason: string;
  source: 'catalog' | 'browser';
  checkedAt?: string;
  provider?: string;
}

export interface PlaybackTitleReport {
  item: MediaItem;
  state: PlaybackState;
  proofState: PlaybackProofState;
  reason: string;
  episodes: PlaybackEpisodeReport[];
  incidentCount: number;
  totalEpisodes: number;
  lastCheckedAt?: string;
}

export interface PlaybackReport {
  generatedAt: string;
  titleCount: number;
  clearCount: number;
  limitedCount: number;
  downCount: number;
  titles: PlaybackTitleReport[];
}

const STORAGE_KEY = 'vm_playback_evidence_v2';
const LEGACY_STORAGE_KEY = 'vm_playback_evidence_v1';
const STORAGE_CAP = 1000;
const RECENT_FAILURE_WINDOW_MS = 24 * 60 * 60 * 1000;
export const PLAYBACK_EVIDENCE_TTL_MS = 24 * 60 * 60 * 1000;
const STATUS_EVENT = 'viewmaxxing:playback-status-updated';

function finitePositive(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function validTimestamp(value: unknown): string | undefined {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return undefined;
  return value;
}

function getDirectKind(kind: MediaKind): 'movie' | 'tv' | 'anime' {
  return kind === 'Movie' ? 'movie' : kind === 'Anime' ? 'anime' : 'tv';
}

export function getPlaybackEvidenceKey(
  mediaId: string,
  kind: MediaKind,
  seasonNumber?: number,
  episodeNumber?: number,
): string {
  if (kind === 'Movie') return `${mediaId}:movie`;
  const season = Number.isFinite(seasonNumber) ? Number(seasonNumber) : 1;
  const episode = Number.isFinite(episodeNumber) ? Number(episodeNumber) : 1;
  return `${mediaId}:s${season}e${episode}`;
}

function normalizeEvidence(value: unknown, fallbackKey?: string): PlaybackEvidence | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const mediaId = typeof record.mediaId === 'string' ? record.mediaId : '';
  const title = typeof record.title === 'string' ? record.title : '';
  const kind = record.kind === 'Movie' || record.kind === 'Series' || record.kind === 'Anime'
    ? record.kind
    : null;
  const checkedAt = validTimestamp(record.checkedAt);
  const status = record.status === 'working' || record.status === 'failed' ? record.status : null;
  if (!mediaId || !title || !kind || !checkedAt || !status) return null;

  const seasonNumber = Number.isFinite(Number(record.seasonNumber))
    ? Number(record.seasonNumber)
    : undefined;
  const episodeNumber = Number.isFinite(Number(record.episodeNumber))
    ? Number(record.episodeNumber)
    : undefined;
  const key = typeof record.key === 'string' && record.key
    ? record.key
    : fallbackKey || getPlaybackEvidenceKey(mediaId, kind, seasonNumber, episodeNumber);
  // The expiry is derived from the check time instead of trusting a client
  // supplied extension. Old records are therefore honest after this change.
  const expiresAt = new Date(Date.parse(checkedAt) + PLAYBACK_EVIDENCE_TTL_MS).toISOString();

  return {
    key,
    mediaId,
    title,
    kind,
    ...(kind !== 'Movie' && seasonNumber !== undefined ? { seasonNumber } : {}),
    ...(kind !== 'Movie' && episodeNumber !== undefined ? { episodeNumber } : {}),
    status,
    checkedAt,
    expiresAt,
    message: typeof record.message === 'string' && record.message
      ? record.message
      : status === 'working'
        ? 'Native playback passed the browser checks.'
        : 'The approved playback route did not become playable in this browser.',
    ...(typeof record.provider === 'string' && record.provider ? { provider: record.provider } : {}),
    ...(finitePositive(record.durationSeconds) ? { durationSeconds: finitePositive(record.durationSeconds) } : {}),
    ...(finitePositive(record.expectedDurationSeconds)
      ? { expectedDurationSeconds: finitePositive(record.expectedDurationSeconds) }
      : {}),
  };
}

function readEvidenceMap(): Record<string, PlaybackEvidence> {
  if (typeof localStorage === 'undefined') return {};

  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      const current = Object.fromEntries(
        Object.entries(parsed)
          .map(([key, value]) => [key, normalizeEvidence(value, key)] as const)
          .filter((entry): entry is [string, PlaybackEvidence] => Boolean(entry[1])),
      );
      if (Object.keys(current).length > 0) return current;
    }
  } catch {
    // A malformed diagnostic record must never block playback.
  }

  // Migrate the previous evidence vocabulary without reviving its misleading
  // public labels. A prior Verified result means the route worked; every
  // other recorded result becomes a failed browser observation.
  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || '{}') as Record<string, unknown>;
    if (!legacy || typeof legacy !== 'object') return {};
    return Object.fromEntries(
      Object.entries(legacy)
        .map(([key, value]) => {
          if (!value || typeof value !== 'object') return [key, null] as const;
          const old = value as Record<string, unknown>;
          const oldStatus = old.status;
          const migrated = {
            ...old,
            key,
            status: oldStatus === 'verified' ? 'working' : 'failed',
            message: typeof old.message === 'string' ? old.message : undefined,
          };
          return [key, normalizeEvidence(migrated, key)] as const;
        })
        .filter((entry): entry is [string, PlaybackEvidence] => Boolean(entry[1])),
    );
  } catch {
    return {};
  }
}

function dispatchStatusUpdate(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(STATUS_EVENT));
}

export function getPlaybackStatusEventName(): string {
  return STATUS_EVENT;
}

export function readPlaybackEvidence(): PlaybackEvidence[] {
  return Object.values(readEvidenceMap())
    .sort((a, b) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt));
}

export function getPlaybackEvidence(
  mediaId: string,
  kind: MediaKind,
  seasonNumber?: number,
  episodeNumber?: number,
): PlaybackEvidence | undefined {
  return readEvidenceMap()[getPlaybackEvidenceKey(mediaId, kind, seasonNumber, episodeNumber)];
}

export function isPlaybackEvidenceFresh(evidence: PlaybackEvidence | undefined, now = Date.now()): boolean {
  if (!evidence || evidence.status !== 'working') return false;
  const checkedAt = Date.parse(evidence.checkedAt);
  const expiresAt = Date.parse(evidence.expiresAt);
  return Number.isFinite(checkedAt)
    && Number.isFinite(expiresAt)
    && checkedAt <= now + 5 * 60 * 1000
    && expiresAt > now;
}

export function getPlaybackEvidenceProofState(
  evidence: PlaybackEvidence | undefined,
  now = Date.now(),
): PlaybackProofState {
  if (isPlaybackEvidenceFresh(evidence, now)) return 'verified';
  if (isRecentFailure(evidence, now)) return 'quarantined';
  return 'not-recently-tested';
}

export function recordPlaybackEvidence(input: PlaybackEvidenceInput): PlaybackEvidence {
  const actualDurationSeconds = finitePositive(input.actualDurationSeconds);
  const expectedDurationSeconds = finitePositive(input.expectedDurationSeconds);
  const outcome: PlaybackEvidenceStatus = input.outcome === 'ready' ? 'working' : input.outcome;
  const checkedAt = new Date();
  const evidence: PlaybackEvidence = {
    key: getPlaybackEvidenceKey(input.mediaId, input.kind, input.seasonNumber, input.episodeNumber),
    mediaId: input.mediaId,
    title: input.title,
    kind: input.kind,
    ...(input.kind !== 'Movie' && Number.isFinite(input.seasonNumber)
      ? { seasonNumber: Number(input.seasonNumber) }
      : {}),
    ...(input.kind !== 'Movie' && Number.isFinite(input.episodeNumber)
      ? { episodeNumber: Number(input.episodeNumber) }
      : {}),
    status: outcome,
    checkedAt: checkedAt.toISOString(),
    expiresAt: new Date(checkedAt.getTime() + PLAYBACK_EVIDENCE_TTL_MS).toISOString(),
    message: outcome === 'working'
      ? 'Playback passed native identity, duration, rendered-frame, and forward-progress checks.'
      : plainEnglishReason(input.error),
    ...(input.provider ? { provider: input.provider } : {}),
    ...(actualDurationSeconds ? { durationSeconds: actualDurationSeconds } : {}),
    ...(expectedDurationSeconds ? { expectedDurationSeconds } : {}),
  };

  if (typeof localStorage !== 'undefined') {
    try {
      const next = readEvidenceMap();
      next[evidence.key] = evidence;
      const bounded = Object.fromEntries(
        Object.entries(next)
          .sort(([, a], [, b]) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt))
          .slice(0, STORAGE_CAP),
      );
      localStorage.setItem(STORAGE_KEY, JSON.stringify(bounded));
    } catch {
      // Evidence is diagnostic only; storage failures must never block playback.
    }
  }

  dispatchStatusUpdate();
  return evidence;
}

export function plainEnglishReason(error?: string): string {
  const normalized = String(error || '').replace(/\s+/g, ' ').trim();
  const lower = normalized.toLowerCase();
  if (/cam|hdcam|camrip|telesync|telecine|watermark/.test(lower)) {
    return 'Only a camera-quality copy was found, so playback stays off until a clean source is verified.';
  }
  if (/rate.?limit|ip blocked|excessive|too many requests/.test(lower)) {
    return 'The upstream provider is rate-limiting requests right now. Other titles may still work.';
  }
  if (/\b403\b|forbidden|refused/.test(lower)) {
    return 'The provider refused this request from the current network.';
  }
  if (/\b404\b|not found|does not have/.test(lower)) {
    return 'The provider does not have this title or episode at that route.';
  }
  if (/too short|duration|wrong source/.test(lower)) {
    return 'The returned video was too short for this title, so it was rejected as the wrong source.';
  }
  if (/identity|mismatch|unrelated|requested episode/.test(lower)) {
    return 'The returned video did not match the requested title or episode, so it was rejected.';
  }
  if (/manifest|m3u8|hls|playlist/.test(lower)) {
    return 'The provider returned a stream, but its media playlist could not be loaded.';
  }
  if (/segment|forward|advanc|loop|playhead/.test(lower)) {
    return 'The stream started but did not keep advancing through the requested episode.';
  }
  return 'The approved playback route did not return a usable stream after retries.';
}

function catalogReason(item: MediaItem, episode?: Episode): string | null {
  if (item.status === 'offline') {
    return 'All known approved routes failed for this title, so it remains unavailable until one passes title, duration, and native-progress checks.';
  }
  if (item.status === 'cam') {
    return 'Only a camera-quality copy was found, so playback stays off until a clean source is verified.';
  }
  if (episode?.playbackAvailable === false) {
    return 'This episode stays visible, but its approved routes have not returned a safe stream yet.';
  }
  return null;
}

function isRecentFailure(evidence: PlaybackEvidence | undefined, now: number): boolean {
  return Boolean(
    evidence
      && evidence.status === 'failed'
      && now - Date.parse(evidence.checkedAt) <= RECENT_FAILURE_WINDOW_MS
      && now - Date.parse(evidence.checkedAt) >= -5 * 60 * 1000,
  );
}

function episodeReport(item: MediaItem, seasonNumber: number, episode: Episode, now: number, evidenceMap: Record<string, PlaybackEvidence>): PlaybackEpisodeReport {
  const evidence = evidenceMap[getPlaybackEvidenceKey(item.id, item.kind, seasonNumber, episode.episodeNumber)];
  const catalogBlock = catalogReason(item, episode);
  if (catalogBlock) {
    return {
      seasonNumber,
      episodeNumber: episode.episodeNumber,
      title: episode.title,
      state: item.status === 'cam' ? 'limited' : 'down',
      proofState: 'quarantined',
      reason: catalogBlock,
      source: 'catalog',
      ...(evidence ? { checkedAt: evidence.checkedAt } : {}),
      ...(evidence?.provider ? { provider: evidence.provider } : {}),
    };
  }

  if (isRecentFailure(evidence, now)) {
    return {
      seasonNumber,
      episodeNumber: episode.episodeNumber,
      title: episode.title,
      state: 'down',
      proofState: 'quarantined',
      reason: plainEnglishReason(evidence?.message),
      source: 'browser',
      checkedAt: evidence?.checkedAt,
      ...(evidence?.provider ? { provider: evidence.provider } : {}),
    };
  }

  const proofState = getPlaybackEvidenceProofState(evidence, now);
  const isFresh = proofState === 'verified';
  return {
    seasonNumber,
    episodeNumber: episode.episodeNumber,
    title: episode.title,
    state: item.status === 'cam' ? 'limited' : 'clear',
    proofState: item.status === 'cam' ? 'quarantined' : proofState,
    reason: item.status === 'cam'
      ? 'Playback is limited to the currently available camera-quality copy.'
      : isFresh
        ? 'Fresh native playback proof is recorded for this episode.'
        : evidence?.status === 'working'
          ? 'The previous native playback proof expired; play it again to refresh the check.'
          : 'No catalog block or recent browser failure is recorded.',
    source: isFresh ? 'browser' : 'catalog',
    ...(evidence ? { checkedAt: evidence.checkedAt } : {}),
    ...(evidence?.provider ? { provider: evidence.provider } : {}),
  };
}

export function getTitlePlaybackReport(item: MediaItem, now = Date.now()): PlaybackTitleReport {
  return buildTitlePlaybackReport(item, now, readEvidenceMap());
}

function buildTitlePlaybackReport(item: MediaItem, now: number, evidenceMap: Record<string, PlaybackEvidence>): PlaybackTitleReport {
  const seasons = item.kind === 'Movie' ? [] : item.seasons || [];
  const episodes = seasons.flatMap(season => season.episodes.map(episode =>
    episodeReport(item, season.seasonNumber, episode, now, evidenceMap),
  ));

  if (item.kind === 'Movie' || episodes.length === 0) {
    const evidence = evidenceMap[getPlaybackEvidenceKey(item.id, item.kind)];
    const catalogBlock = catalogReason(item);
    const evidenceProofState = getPlaybackEvidenceProofState(evidence, now);
    const state: PlaybackState = catalogBlock
      ? item.status === 'cam' ? 'limited' : 'down'
      : isRecentFailure(evidence, now) ? 'down' : item.status === 'cam' ? 'limited' : 'clear';
    const proofState: PlaybackProofState = catalogBlock || isRecentFailure(evidence, now)
      ? 'quarantined'
      : item.status === 'cam'
        ? 'quarantined'
        : evidenceProofState;
    const reason = catalogBlock
      || (isRecentFailure(evidence, now)
        ? plainEnglishReason(evidence?.message)
        : proofState === 'verified'
          ? 'Fresh native playback proof is recorded for this title.'
          : evidence?.status === 'working'
            ? 'The previous native playback proof expired; play it again to refresh the check.'
            : 'No catalog block or recent browser failure is recorded.');
    return {
      item,
      state,
      proofState,
      reason,
      episodes,
      incidentCount: state === 'clear' ? 0 : 1,
      totalEpisodes: episodes.length,
      ...(evidence ? { lastCheckedAt: evidence.checkedAt } : {}),
    };
  }

  const downEpisodes = episodes.filter(episode => episode.state === 'down');
  const limitedEpisodes = episodes.filter(episode => episode.state === 'limited');
  const state: PlaybackState = downEpisodes.length === episodes.length
    ? 'down'
    : downEpisodes.length > 0 || limitedEpisodes.length > 0
      ? 'limited'
      : 'clear';
  const firstIncident = downEpisodes[0] || limitedEpisodes[0];
  const proofState: PlaybackProofState = episodes.some(episode => episode.proofState === 'quarantined')
    ? 'quarantined'
    : episodes.length > 0 && episodes.every(episode => episode.proofState === 'verified')
      ? 'verified'
      : 'not-recently-tested';
  const reason = state === 'clear'
    ? proofState === 'verified'
      ? 'Fresh native playback proof is recorded for every tracked episode.'
      : 'No catalog block or recent browser failure is recorded; older native proof may need refreshing.'
    : downEpisodes.length === episodes.length
      ? `All ${episodes.length} episodes are unavailable. ${firstIncident?.reason || 'No approved playback route is available right now.'}`
      : downEpisodes.length > 0
        ? `${downEpisodes.length} episode${downEpisodes.length === 1 ? '' : 's'} ${downEpisodes.length === 1 ? 'is' : 'are'} unavailable. ${firstIncident?.reason || ''}`.trim()
        : firstIncident?.reason || 'Playback is limited for this title right now.';
  const checkedAt = episodes
    .map(episode => episode.checkedAt)
    .filter((value): value is string => Boolean(value))
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];

  return {
    item,
    state,
    proofState,
    reason,
    episodes,
    incidentCount: downEpisodes.length + limitedEpisodes.length,
    totalEpisodes: episodes.length,
    ...(checkedAt ? { lastCheckedAt: checkedAt } : {}),
  };
}

export function getPlaybackReport(items: MediaItem[], now = Date.now()): PlaybackReport {
  const evidenceMap = readEvidenceMap();
  const titles = items
    .map(item => buildTitlePlaybackReport(item, now, evidenceMap))
    .sort((a, b) => {
      const stateRank: Record<PlaybackState, number> = { down: 0, limited: 1, clear: 2 };
      return stateRank[a.state] - stateRank[b.state] || a.item.title.localeCompare(b.item.title);
    });
  return {
    generatedAt: new Date(now).toISOString(),
    titleCount: titles.length,
    clearCount: titles.filter(title => title.state === 'clear').length,
    limitedCount: titles.filter(title => title.state === 'limited').length,
    downCount: titles.filter(title => title.state === 'down').length,
    titles,
  };
}

export function formatMediaKind(kind: MediaKind): string {
  return kind === 'Movie' ? 'Movie' : kind === 'Anime' ? 'Anime' : 'Show';
}

export function formatEpisodeLabel(seasonNumber: number, episodeNumber: number): string {
  return `S${seasonNumber} E${episodeNumber}`;
}

export function formatPlaybackEvidenceAge(checkedAt?: string, now = Date.now()): string {
  if (!checkedAt || !Number.isFinite(Date.parse(checkedAt))) return 'Not recently checked';
  const age = Math.max(0, now - Date.parse(checkedAt));
  if (age < 60 * 1000) return 'Checked just now';
  const minutes = Math.floor(age / (60 * 1000));
  if (minutes < 60) return `Checked ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Checked ${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `Checked ${days}d ago`;
}

export function formatPlaybackProofState(state: PlaybackProofState): string {
  if (state === 'verified') return 'Fresh native proof';
  if (state === 'quarantined') return 'Playback quarantined';
  return 'Proof needs refresh';
}

export function getPlaybackFailureWindowMs(): number {
  return RECENT_FAILURE_WINDOW_MS;
}

// Keep the direct-kind helper in this module so the public service remains
// compatible with older callers that imported it while the status model was
// being rebuilt.
export function getPlaybackDirectKind(kind: MediaKind): 'movie' | 'tv' | 'anime' {
  return getDirectKind(kind);
}
