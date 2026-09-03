import { Episode, MediaItem, MediaKind } from '../types/media';
import { ACCEPTED_DURATION_VARIANCE, getMinimumPlayableDurationSeconds } from './directPlaybackService';

export type PlaybackStatus = 'verified' | 'degraded' | 'unavailable' | 'not-checked';

export interface PlaybackEvidence {
  key: string;
  mediaId: string;
  title: string;
  kind: MediaKind;
  seasonNumber?: number;
  episodeNumber?: number;
  status: Exclude<PlaybackStatus, 'not-checked'>;
  checkedAt: string;
  message: string;
  provider?: string;
  durationSeconds?: number;
  expectedDurationSeconds?: number;
  minimumDurationSeconds?: number;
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
  outcome: 'ready' | 'failed';
  error?: string;
}

export interface DurationAssessment {
  status: Exclude<PlaybackStatus, 'not-checked'>;
  message: string;
  minimumDurationSeconds: number;
}

export interface PlaybackStatusEntry {
  status: PlaybackStatus;
  label: string;
  message: string;
  evidence?: PlaybackEvidence;
}

export interface EpisodePlaybackStatus extends PlaybackStatusEntry {
  seasonNumber: number;
  episodeNumber: number;
  episode: Episode;
}

export interface TitlePlaybackStatus extends PlaybackStatusEntry {
  item: MediaItem;
  totalEpisodes: number;
  checkedEpisodes: number;
  verifiedEpisodes: number;
  degradedEpisodes: number;
  unavailableEpisodes: number;
  catalogUnavailableEpisodes: number;
  notCheckedEpisodes: number;
  episodes: EpisodePlaybackStatus[];
}

const STORAGE_KEY = 'vm_playback_evidence_v1';
const STORAGE_CAP = 1000;
const STATUS_EVENT = 'viewmaxxing:playback-status-updated';

function isPlaybackStatus(value: unknown): value is PlaybackStatus {
  return value === 'verified'
    || value === 'degraded'
    || value === 'unavailable'
    || value === 'not-checked';
}

function getDirectKind(kind: MediaKind): 'movie' | 'tv' | 'anime' {
  return kind === 'Movie' ? 'movie' : kind === 'Anime' ? 'anime' : 'tv';
}

function finitePositive(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function formatSeconds(seconds: number): string {
  return `${Math.round(seconds)}s`;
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

export function assessPlaybackDuration(
  kind: MediaKind,
  expectedDurationSeconds: number | undefined,
  actualDurationSeconds: number | undefined,
): DurationAssessment {
  const expected = finitePositive(expectedDurationSeconds);
  const actual = finitePositive(actualDurationSeconds);
  const minimumDurationSeconds = getMinimumPlayableDurationSeconds(getDirectKind(kind), expected);

  if (!actual) {
    return {
      status: 'unavailable',
      minimumDurationSeconds,
      message: 'The provider did not expose a usable on-demand duration.',
    };
  }

  if (actual < minimumDurationSeconds) {
    return {
      status: 'unavailable',
      minimumDurationSeconds,
      message: `Returned media is ${formatSeconds(actual)}; the accepted minimum is ${formatSeconds(minimumDurationSeconds)}.`,
    };
  }

  if (expected && actual < expected * (1 - ACCEPTED_DURATION_VARIANCE)) {
    return {
      status: 'degraded',
      minimumDurationSeconds,
      message: `Native playback passed, but this cut is outside the accepted ${Math.round(ACCEPTED_DURATION_VARIANCE * 100)}% duration tolerance: ${formatSeconds(actual)} versus the ${formatSeconds(expected)} catalog estimate.`,
    };
  }

  return {
    status: 'verified',
    minimumDurationSeconds,
    message: `Native playback passed identity, duration tolerance, rendered-frame, and forward-progress checks at ${formatSeconds(actual)}.`,
  };
}

function readEvidenceMap(): Record<string, PlaybackEvidence> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([, value]) => {
        if (!value || typeof value !== 'object') return false;
        const record = value as Record<string, unknown>;
        return typeof record.key === 'string'
          && typeof record.mediaId === 'string'
          && typeof record.title === 'string'
          && isPlaybackStatus(record.status)
          && record.status !== 'not-checked'
          && typeof record.checkedAt === 'string'
          && typeof record.message === 'string';
      }),
    ) as Record<string, PlaybackEvidence>;
  } catch {
    return {};
  }
}

function dispatchStatusUpdate(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(STATUS_EVENT));
}

export function readPlaybackEvidence(): PlaybackEvidence[] {
  return Object.values(readEvidenceMap())
    .sort((a, b) => b.checkedAt.localeCompare(a.checkedAt));
}

export function getPlaybackEvidence(
  mediaId: string,
  kind: MediaKind,
  seasonNumber?: number,
  episodeNumber?: number,
): PlaybackEvidence | undefined {
  return readEvidenceMap()[getPlaybackEvidenceKey(mediaId, kind, seasonNumber, episodeNumber)];
}

export function recordPlaybackEvidence(input: PlaybackEvidenceInput): PlaybackEvidence {
  const duration = finitePositive(input.actualDurationSeconds);
  const assessment = input.outcome === 'ready'
    ? assessPlaybackDuration(input.kind, input.expectedDurationSeconds, duration)
    : duration
      ? assessPlaybackDuration(input.kind, input.expectedDurationSeconds, duration)
      : {
        status: 'unavailable' as const,
        minimumDurationSeconds: getMinimumPlayableDurationSeconds(
          getDirectKind(input.kind),
          finitePositive(input.expectedDurationSeconds),
        ),
        message: input.error || 'Native playback did not become ready after the approved retries.',
      };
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
    status: assessment.status,
    checkedAt: new Date().toISOString(),
    message: input.outcome === 'failed' && !duration
      ? input.error || assessment.message
      : assessment.message,
    ...(input.provider ? { provider: input.provider } : {}),
    ...(duration ? { durationSeconds: duration } : {}),
    ...(finitePositive(input.expectedDurationSeconds)
      ? { expectedDurationSeconds: finitePositive(input.expectedDurationSeconds) }
      : {}),
    minimumDurationSeconds: assessment.minimumDurationSeconds,
  };

  if (typeof localStorage !== 'undefined') {
    try {
      const next = readEvidenceMap();
      next[evidence.key] = evidence;
      const bounded = Object.fromEntries(
        Object.entries(next)
          .sort(([, a], [, b]) => b.checkedAt.localeCompare(a.checkedAt))
          .slice(0, STORAGE_CAP),
      );
      localStorage.setItem(STORAGE_KEY, JSON.stringify(bounded));
    } catch {
      // Evidence is a diagnostic enhancement; playback must work if storage is unavailable.
    }
  }
  dispatchStatusUpdate();
  return evidence;
}

export function statusLabel(status: PlaybackStatus): string {
  switch (status) {
    case 'verified': return 'Verified';
    case 'degraded': return 'Review';
    case 'unavailable': return 'Unavailable';
    case 'not-checked': return 'Not checked';
  }
}

function staticEpisodeStatus(item: MediaItem, episode: Episode): PlaybackStatusEntry | null {
  if (item.status === 'offline') {
    return {
      status: 'unavailable',
      label: 'Unavailable',
      message: item.statusNote || 'The catalog currently marks this title offline.',
    };
  }
  if (episode.playbackAvailable === false) {
    return {
      status: 'unavailable',
      label: 'Unavailable',
      message: item.statusNote || 'No safe playback route is currently verified for this episode.',
    };
  }
  return null;
}

export function getEpisodePlaybackStatus(
  item: MediaItem,
  seasonNumber: number,
  episode: Episode,
): EpisodePlaybackStatus {
  const staticStatus = staticEpisodeStatus(item, episode);
  const evidence = getPlaybackEvidence(item.id, item.kind, seasonNumber, episode.episodeNumber);
  const entry = staticStatus
    ? {
      ...staticStatus,
      ...(evidence ? { evidence } : {}),
    }
    : evidence
      ? {
        status: evidence.status,
        label: statusLabel(evidence.status),
        message: evidence.message,
        evidence,
      }
      : {
        status: 'not-checked' as const,
        label: 'Not checked',
        message: 'This episode has not been played through the native player in this browser yet.',
      };
  return {
    ...entry,
    seasonNumber,
    episodeNumber: episode.episodeNumber,
    episode,
  };
}

export function getTitlePlaybackStatus(item: MediaItem): TitlePlaybackStatus {
  const episodes = (item.seasons || []).flatMap(season =>
    season.episodes.map(episode => getEpisodePlaybackStatus(item, season.seasonNumber, episode)),
  );

  if (item.kind === 'Movie' || episodes.length === 0) {
    const evidence = getPlaybackEvidence(item.id, item.kind);
    const staticStatus: PlaybackStatusEntry | null = item.status === 'offline'
      ? {
        status: 'unavailable',
        label: 'Unavailable',
        message: item.statusNote || 'The catalog currently marks this title offline.',
      }
      : item.status === 'cam'
        ? {
          status: 'degraded',
        label: 'Review',
        message: item.statusNote || 'This title is marked as a low-quality CAM source.',
        }
      : null;
    const status: PlaybackStatusEntry = staticStatus
      ? {
        ...staticStatus,
        message: evidence ? staticStatus.message : `${staticStatus.message} This browser has not played it through the native player yet.`,
        ...(evidence ? { evidence } : {}),
      }
      : evidence
          ? { status: evidence.status, label: statusLabel(evidence.status), message: evidence.message, evidence }
          : {
            status: 'not-checked',
            label: 'Not checked',
            message: 'This title has not been played through the native player in this browser yet.',
          };
    return {
      ...status,
      item,
      totalEpisodes: 0,
      checkedEpisodes: evidence ? 1 : 0,
      verifiedEpisodes: status.status === 'verified' && evidence ? 1 : 0,
      degradedEpisodes: status.status === 'degraded' && evidence ? 1 : 0,
      unavailableEpisodes: status.status === 'unavailable' && evidence ? 1 : 0,
      catalogUnavailableEpisodes: status.status === 'unavailable' && !evidence ? 1 : 0,
      notCheckedEpisodes: status.status === 'not-checked' ? 1 : 0,
      episodes,
    };
  }

  // A catalog block is not a browser playback check. Keep the title's current
  // status honest while counting browser evidence separately, so an offline
  // catalog entry cannot masquerade as a sweep of every episode.
  const checkedEpisodes = episodes.filter(entry => Boolean(entry.evidence)).length;
  const verifiedEpisodes = episodes.filter(entry => entry.status === 'verified' && Boolean(entry.evidence)).length;
  const degradedEpisodes = episodes.filter(entry => entry.status === 'degraded' && Boolean(entry.evidence)).length;
  const unavailableEpisodes = episodes.filter(entry => entry.status === 'unavailable' && Boolean(entry.evidence)).length;
  const catalogUnavailableEpisodes = episodes.filter(entry => entry.status === 'unavailable' && !entry.evidence).length;
  const notCheckedEpisodes = episodes.filter(entry => entry.status === 'not-checked').length;
  const allUnavailable = episodes.every(entry => entry.status === 'unavailable');
  const attentionEpisodes = unavailableEpisodes + degradedEpisodes + catalogUnavailableEpisodes;
  let status: PlaybackStatus;
  let label: string;
  let message: string;

  if (allUnavailable) {
    status = 'unavailable';
    label = 'Unavailable';
    if (catalogUnavailableEpisodes === episodes.length && checkedEpisodes === 0) {
      message = `The catalog currently blocks all ${episodes.length} episodes; none has been played in this browser. This is a route-policy result, not a background crawl.`;
    } else if (catalogUnavailableEpisodes > 0) {
      message = `${catalogUnavailableEpisodes} of ${episodes.length} episodes are catalog-blocked and untested here; ${unavailableEpisodes} browser check${unavailableEpisodes === 1 ? '' : 's'} also failed.`;
    } else {
      message = `All ${episodes.length} episodes have a recorded browser playback failure; retrying a failed episode can replace this status.`;
    }
  } else if (attentionEpisodes > 0) {
    status = 'degraded';
    label = 'Review';
    const browserAttention = unavailableEpisodes + degradedEpisodes;
    const browserNote = browserAttention > 0
      ? `${browserAttention} browser check${browserAttention === 1 ? '' : 's'} need review.`
      : 'No browser playback failure is recorded.';
    const catalogNote = catalogUnavailableEpisodes > 0
      ? ` ${catalogUnavailableEpisodes} catalog-blocked episode${catalogUnavailableEpisodes === 1 ? '' : 's'} remain untested here.`
      : '';
    const notCheckedNote = notCheckedEpisodes > 0
      ? ` ${notCheckedEpisodes} other episode${notCheckedEpisodes === 1 ? '' : 's'} remain untested in this browser.`
      : '';
    message = `${attentionEpisodes} of ${episodes.length} episodes need attention; ${browserNote}${catalogNote}${notCheckedNote}`;
  } else if (verifiedEpisodes === episodes.length) {
    status = 'verified';
    label = 'Verified';
    message = `All ${episodes.length} episodes have passed native playback checks in this browser.`;
  } else {
    status = 'not-checked';
    label = 'Not checked';
    message = `${notCheckedEpisodes} of ${episodes.length} episodes have not been played through the native player in this browser.`;
  }

  return {
    status,
    label,
    message,
    item,
    totalEpisodes: episodes.length,
    checkedEpisodes,
    verifiedEpisodes,
    degradedEpisodes,
    unavailableEpisodes,
    catalogUnavailableEpisodes,
    notCheckedEpisodes,
    episodes,
  };
}

export function getPlaybackStatusEventName(): string {
  return STATUS_EVENT;
}
